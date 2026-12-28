#pragma once
#include <opencv2/imgproc.hpp>
#include <opencv2/photo.hpp>
#include <algorithm>
#include <cmath>
#include <string>
#include <vector>

namespace scan_tools {
using namespace cv;

inline Mat luminance(const Mat& rgb) {
    Mat y;
    cvtColor(rgb, y, COLOR_RGB2GRAY);
    return y;
}

struct Gutter {
    int top = -1, bottom = -1;
    int at(double fraction) const { return cvRound(top + (bottom-top)*fraction); }
};

// Score lines through 48 horizontal samples. Refine each candidate to
// the middle of the shaded band so wide, flat shadows don't bias the cut.
inline Gutter gutter(const Mat& y) {
    if (y.cols < 80 || y.rows < 48) return {};
    Mat samples(48,y.cols,CV_8U);
    for (int j=0;j<48;++j) y.row((2*j+1)*y.rows/96).copyTo(samples.row(j));
    blur(samples,samples,Size(std::max(3,y.cols/160)|1,1));
    const int step=y.cols/18;
    Gutter best;
    double score=12;
    std::vector<double> support(y.cols);
    for (int slope=-12;slope<=12;++slope) {
        int drift=cvRound(slope*y.cols/200.);
        int offset[48];
        for (int j=0;j<48;++j) offset[j]=cvRound(drift*(2*j-47)/48.);
        for (int x=y.cols/3;x<2*y.cols/3;x+=std::max(1,y.cols/900)) {
            int votes=0, sum=0;
            for (int j=0;j<48;++j) {
                const auto* row=samples.ptr<uchar>(j);
                int i=x+offset[j];
                int diff=std::min(row[i-step],row[i+step])-row[i];
                votes+=diff>10;
                sum+=std::clamp(diff,0,100);
            }
            double quality=sum/48.-12*std::abs(double(x)/y.cols-.5)-.05*std::abs(slope);
            if (votes>=27) support[x]=std::max(support[x],sum/48.);
            if (votes>=30 && quality>score) {
                score=quality;
                best={x-drift,x+drift};
            }
        }
    }
    if (best.top<0) return best;
    // A second, similarly strong rule away from the fold makes a table
    // or multi-column layout ambiguous. Leave those to manual splitting.
    int center=best.at(.5);
    for (int x=y.cols/3;x<2*y.cols/3;++x) {
        if (std::abs(x-center)>step && support[x]>=std::max(12.,support[center]*.70)) return {};
    }
    std::vector<int> corrections;
    for (int j=0;j<48;++j) {
        int x=best.at((j+.5)/48.);
        const auto* row=samples.ptr<uchar>(j);
        int threshold=(row[x]+std::min(row[x-step],row[x+step]))/2;
        if (threshold-row[x]<5) continue;
        int a=x,b=x;
        while (a>x-step && row[a-1]<threshold) --a;
        while (b<x+step && row[b+1]<threshold) ++b;
        corrections.push_back((a+b)/2-x);
    }
    if (!corrections.empty()) {
        std::sort(corrections.begin(),corrections.end());
        int shift=corrections[corrections.size()/2];
        best.top+=shift;
        best.bottom+=shift;
    }
    return best;
}

inline int spine(const Mat& y) { return gutter(y).at(.5); }

inline void liftGutter(Mat& rgb) {
    Mat y=luminance(rgb);
    Gutter fold=gutter(y);
    if (fold.top<0) return;
    int radius=y.cols/18;
    Mat strip(y.rows,2*radius+1,CV_8U),profile;
    for (int j=0;j<y.rows;++j) {
        int x=fold.at(j/double(y.rows-1));
        y.row(j).colRange(x-radius,x+radius+1).copyTo(strip.row(j));
    }
    reduce(strip,profile,0,REDUCE_AVG,CV_32F);
    float paper=std::min(profile.at<float>(0,0),profile.at<float>(0,2*radius));
    for (int j=0;j<y.rows;++j) {
        int x=fold.at(j/double(y.rows-1));
        auto* pixels=rgb.ptr<Vec3b>(j)+x;
        for (int d=-radius;d<=radius;++d) {
            double gain=std::clamp(double(paper)/std::max(40.f,profile.at<float>(0,d+radius)),1.,2.5);
            pixels[d]=pixels[d]*(1+(gain-1)*(1-std::abs(d)/double(radius)));
        }
    }
}

// Estimate a quadratic baseline from each connected text band. The median
// curvature rejects titles, indents and individual outlying words.
inline double bend(const Mat& y, double* gradient=nullptr) {
    if (gradient) *gradient=0;
    Mat ink;
    adaptiveThreshold(y,ink,255,ADAPTIVE_THRESH_MEAN_C,THRESH_BINARY_INV,31,12);
    morphologyEx(ink,ink,MORPH_CLOSE,getStructuringElement(MORPH_RECT,Size(std::max(9,y.cols/26),3)));
    std::vector<std::vector<Point>> contours;
    findContours(ink,contours,RETR_EXTERNAL,CHAIN_APPROX_NONE);
    std::vector<double> estimates, centers;
    for (const auto& contour : contours) {
        Rect b=boundingRect(contour);
        if (b.width < y.cols*.42 || b.height > y.rows*.18 || b.height < 3) continue;
        std::vector<int> bottom(b.width,-1);
        for (auto p : contour) bottom[p.x-b.x]=std::max(bottom[p.x-b.x],p.y);
        Mat a(0,3,CV_64F), values(0,1,CV_64F), fit;
        for (int j=0; j<b.width; ++j) {
            if (bottom[j]<0) continue;
            double x=(j+b.x)/double(y.cols)-.5;
            Mat row=(Mat_<double>(1,3)<<x*x,x,1.);
            a.push_back(row);
            values.push_back(double(bottom[j]));
        }
        if (a.rows<12 || !solve(a,values,fit,DECOMP_SVD)) continue;
        double c=fit.at<double>(0);
        if (std::abs(c)<.35*y.rows && norm(a*fit-values)/std::sqrt(a.rows)<std::max(3.,.01*y.rows))
        {
            estimates.push_back(c);
            centers.push_back((b.y+.5*b.height)/y.rows-.5);
        }
    }
    if (estimates.size()<3) return 0;
    // On a curved book the top and bottom lines can bow in opposite
    // directions. Use the median slope of well-separated pairs of lines.
    if (gradient && estimates.size()>=5 && estimates.size()<=160) {
        std::vector<double> slopes;
        for (size_t i=0;i<centers.size();++i) {
            for (size_t j=0;j<i;++j) {
                double dy=centers[i]-centers[j];
                if (std::abs(dy)>.22) slopes.push_back((estimates[i]-estimates[j])/dy);
            }
        }
        if (slopes.size()>=5) {
            std::sort(slopes.begin(),slopes.end());
            double slope=slopes[slopes.size()/2];
            if (std::abs(slope)<.65*y.rows && std::abs(slope)>.015*y.rows) {
                std::vector<double> offsets;
                for (size_t i=0;i<centers.size();++i) offsets.push_back(estimates[i]-slope*centers[i]);
                std::sort(offsets.begin(),offsets.end());
                double mid=offsets[offsets.size()/2];
                int support=0;
                for (double v: offsets) support+=std::abs(v-mid)<.018*y.rows;
                if (support*3>=int(offsets.size())*2 && std::abs(mid)+.5*std::abs(slope)<.35*y.rows) {
                    *gradient=slope;
                    return mid;
                }
            }
        }
    }
    std::sort(estimates.begin(),estimates.end());
    double c=estimates[estimates.size()/2];
    int agree=0;
    for (double v: estimates) agree += std::abs(v-c)<std::max(.008*y.rows,.5*std::abs(c));
    return agree*2>int(estimates.size()) ? c : 0;
}

inline void flatten(Mat page) {
    if (page.cols<100 || page.rows<80) return;
    Mat small;
    double scale=std::min(1.,1200./std::max(page.cols,page.rows));
    resize(page,small,Size(),scale,scale,INTER_AREA);
    double gradient=0;
    double mid=bend(luminance(small),&gradient)/scale;
    gradient/=scale;
    if (std::abs(mid)+.5*std::abs(gradient)<2) return;
    Mat output(page.size(),page.type());
    for (int top=0;top<page.rows;top+=96) {
        int h=std::min(96,page.rows-top);
        Mat map(h,page.cols,CV_32FC2);
        for (int j=0;j<h;++j) {
            int y=top+j;
            double c=mid+gradient*(y/double(page.rows)-.5);
            double taper=std::min(1.,std::min(y,page.rows-1-y)/(.15*page.rows));
            for (int x=0;x<page.cols;++x) {
                double u=x/double(page.cols)-.5;
                map.at<Vec2f>(j,x)=Vec2f(x,y+taper*c*(u*u-.125));
            }
        }
        Mat part=output.rowRange(top,top+h);
        remap(page,part,map,noArray(),INTER_LINEAR,BORDER_REPLICATE);
    }
    output.copyTo(page);
}

inline void normalizePaper(Mat& rgb, bool clean) {
    Mat y=luminance(rgb), field;
    resize(y,field,Size(std::max(1,y.cols/6),std::max(1,y.rows/6)),0,0,INTER_AREA);
    int k=std::clamp(std::min(field.cols,field.rows)/15,5,45)|1;
    morphologyEx(field,field,MORPH_CLOSE,getStructuringElement(MORPH_RECT,Size(k,k)));
    GaussianBlur(field,field,Size(k,k),0);
    resize(field,field,y.size(),0,0,INTER_LINEAR);
    for (int j=0;j<rgb.rows;++j) {
        auto* p=rgb.ptr<Vec3b>(j);
        for(int x=0;x<rgb.cols;++x) {
            int light=field.at<uchar>(j,x);
            double factor=std::clamp(246./std::max(light,1),1.,2.2);
            if (clean) {
                int spread=std::max({p[x][0],p[x][1],p[x][2]})-std::min({p[x][0],p[x][1],p[x][2]});
                if (light>115 && spread<24 && y.at<uchar>(j,x)>=light-9) p[x]=Vec3b(255,255,255);
            } else p[x]=p[x]*factor;
        }
    }
}

// Only accept connected grids with at least four separate intersections.
inline Mat grid(const Mat& y) {
    Mat binary,h,v,both,joints,mask=Mat::zeros(y.size(),CV_8U);
    adaptiveThreshold(y,binary,255,ADAPTIVE_THRESH_MEAN_C,THRESH_BINARY_INV,31,9);
    morphologyEx(binary,h,MORPH_OPEN,getStructuringElement(MORPH_RECT,Size(std::max(16,y.cols/28),1)));
    morphologyEx(binary,v,MORPH_OPEN,getStructuringElement(MORPH_RECT,Size(1,std::max(16,y.rows/28))));
    bitwise_or(h,v,both);
    bitwise_and(h,v,joints);
    std::vector<std::vector<Point>> outlines;
    findContours(both,outlines,RETR_EXTERNAL,CHAIN_APPROX_SIMPLE);
    for (const auto& outline: outlines) {
        Rect r=boundingRect(outline);
        if (r.width<32 || r.height<32) continue;
        std::vector<std::vector<Point>> nodes;
        findContours(joints(r),nodes,RETR_EXTERNAL,CHAIN_APPROX_SIMPLE);
        if (nodes.size()>=4) both(r).copyTo(mask(r));
    }
    return mask;
}

inline void removeFingers(Mat& rgb) {
    Mat chroma,mask;
    cvtColor(rgb,chroma,COLOR_RGB2YCrCb);
    inRange(chroma,Scalar(45,135,72),Scalar(245,181,132),mask);
    int k=std::clamp(std::min(rgb.cols,rgb.rows)/90,3,21)|1;
    Mat kernel=getStructuringElement(MORPH_ELLIPSE,Size(k,k));
    morphologyEx(mask,mask,MORPH_OPEN,kernel);
    std::vector<std::vector<Point>> contours;
    findContours(mask,contours,RETR_EXTERNAL,CHAIN_APPROX_SIMPLE);
    Mat protectedInk;
    mask.setTo(0);
    for (size_t i=0;i<contours.size();++i) {
        Rect b=boundingRect(contours[i]);
        double area=contourArea(contours[i]);
        if (area<rgb.total()*.001 || area>rgb.total()*.055 || area<b.area()*.46) continue;
        bool side=b.x<=k || b.br().x>=rgb.cols-k;
        bool end=b.y<=k || b.br().y>=rgb.rows-k;
        // Rectangular margin labels and sharp polygons are not fingers.
        std::vector<Point> polygon;
        approxPolyDP(contours[i],polygon,.018*arcLength(contours[i],true),true);
        if ((!side && !end) || polygon.size()<5 || area>b.area()*.93) continue;
        if (side && end) {
            // Only accept narrow, rounded fingertips at a corner. Keep
            // dark print inside the contour intact.
            if (polygon.size()<7 || b.width>rgb.cols*.14 || b.height>rgb.rows*.32 || area>rgb.total()*.035) continue;
            if (protectedInk.empty()) compare(luminance(rgb),100,protectedInk,CMP_LT);
        } else if (b.width>rgb.cols*.3 || b.height>rgb.rows*.3) continue;
        drawContours(mask,contours,int(i),Scalar(255),FILLED);
    }
    if (!countNonZero(mask)) return;
    // Never expand the repair mask onto adjacent dark print.
    Mat expanded;
    dilate(mask,expanded,kernel);
    expanded.setTo(0,luminance(rgb)<100);
    bitwise_or(mask,expanded,mask);
    Rect box=boundingRect(mask);
    box=(box+Size(24,24)-Point(12,12)) & Rect(0,0,rgb.cols,rgb.rows);
    Mat repaired;
    inpaint(rgb(box),mask(box),repaired,3,INPAINT_TELEA);
    // Restore dark print only after inpainting so it cannot bleed into
    // the repaired paper as a source pixel inside the fingertip.
    if (!protectedInk.empty()) mask.setTo(0,protectedInk);
    repaired.copyTo(rgb(box),mask(box));
}

inline void sharpen(Mat& rgb) {
    Mat y=luminance(rgb),low;
    GaussianBlur(y,low,Size(5,5),1.2);
    for(int j=0;j<rgb.rows;++j) {
        auto* p=rgb.ptr<Vec3b>(j);
        for(int x=0;x<rgb.cols;++x) {
            int d=int(y.at<uchar>(j,x))-low.at<uchar>(j,x);
            if (std::abs(d)<4) continue;
            int boost=std::clamp(d/2,-14,14);
            for(int c=0;c<3;++c) p[x][c]=saturate_cast<uchar>(p[x][c]+boost);
        }
    }
}

inline bool apply(Mat& source,const std::string& id,bool rgbOrder) {
    if (id!="bookcurve" && id!="bookspine" && id!="deshadow" && id!="cleanpaper" &&
        id!="tablegrid" && id!="fingerfix" && id!="smartzoom") return false;
    if (source.depth()!=CV_8U || source.rows<32 || source.cols<32 ||
        source.rows>=32767 || source.cols>=32767 || source.total()>16000000) return true;
    // Remap the alpha plane together with the text on transparent scans.
    if (id=="bookcurve" && source.channels()==4) {
        Mat gray;
        if (source.cols>source.rows) cvtColor(source,gray,rgbOrder?COLOR_RGBA2GRAY:COLOR_BGRA2GRAY);
        int x=gray.empty() ? -1 : spine(gray);
        if (x<0) flatten(source);
        else { flatten(source.colRange(0,x)); flatten(source.colRange(x,source.cols)); }
        return true;
    }
    Mat rgb;
    if (source.channels()==4) cvtColor(source,rgb,rgbOrder?COLOR_RGBA2RGB:COLOR_BGRA2RGB);
    else if (source.channels()==3 && rgbOrder) rgb=source.clone();
    else if (source.channels()==3) cvtColor(source,rgb,COLOR_BGR2RGB);
    else if (source.channels()==1) cvtColor(source,rgb,COLOR_GRAY2RGB);
    else return true;
    if (id=="bookcurve") {
        int x=rgb.cols>rgb.rows ? spine(luminance(rgb)) : -1;
        if (x<0) flatten(rgb);
        else { flatten(rgb.colRange(0,x)); flatten(rgb.colRange(x,rgb.cols)); }
    } else if (id=="bookspine") liftGutter(rgb);
    else if (id=="deshadow" || id=="cleanpaper") normalizePaper(rgb,id=="cleanpaper");
    else if (id=="tablegrid") {
        Mat lines=grid(luminance(rgb));
        Mat dark;
        rgb.convertTo(dark,-1,.55);
        dark.copyTo(rgb,lines);
    } else if (id=="fingerfix") removeFingers(rgb);
    else sharpen(rgb);
    if (source.channels()==1) cvtColor(rgb,source,COLOR_RGB2GRAY);
    else {
        int mapping[]={0,rgbOrder?0:2,1,1,2,rgbOrder?2:0};
        mixChannels(&rgb,1,&source,1,mapping,3);
    }
    return true;
}
} // namespace scan_tools
