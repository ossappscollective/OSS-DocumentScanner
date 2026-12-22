#include <ScanTools.h>
#include <cassert>
#include <iostream>
using namespace cv;
using namespace scan_tools;

int main() {
    Mat paper(480,640,CV_8UC3,Scalar::all(240));
    assert(spine(luminance(paper))==-1);
    Mat spread=paper.clone();
    rectangle(spread,Rect(310,0,21,480),Scalar::all(120),FILLED);
    assert(std::abs(spine(luminance(spread))-320)<11);
    scan_tools::apply(spread,"bookspine",true);
    assert(spread.at<Vec3b>(200,320)[0]>190);

    Mat tilted=paper.clone();
    line(tilted,{260,0},{320,479},Scalar::all(125),12);
    auto fold=gutter(luminance(tilted));
    assert(std::abs(fold.top-260)<6 && std::abs(fold.bottom-320)<6);
    liftGutter(tilted);
    assert(tilted.at<Vec3b>(80,270)[0]>190 && tilted.at<Vec3b>(400,310)[0]>190);
    Mat partial=paper.clone();
    line(partial,{320,0},{320,180},Scalar::all(90),12);
    assert(spine(luminance(partial))==-1);

    Mat ruled=paper.clone();
    for (int x : {240,320,400}) line(ruled,{x,0},{x,479},Scalar::all(60),4);
    assert(spine(luminance(ruled))==-1);
    Mat unchanged=ruled.clone();
    scan_tools::apply(ruled,"bookspine",true);
    assert(norm(ruled,unchanged,NORM_INF)==0);

    Mat varying=paper.clone();
    for (int y=80;y<=400;y+=40) {
        for (int x=50;x<590;++x) {
            double u=x/640.-.5;
            int offset=cvRound(200*(y/480.-.5)*u*u);
            line(varying,{x,y+offset},{x,y+offset+4},Scalar::all(30));
        }
    }
    double gradient=0;
    bend(luminance(varying),&gradient);
    assert(gradient>150);
    flatten(varying);
    bend(luminance(varying),&gradient);
    assert(std::abs(gradient)<30);

    Mat text=paper.clone();
    for(int y=50;y<425;y+=40)
        for(int x=50;x<590;++x){
            double t=x/640.-.5;
            line(text,Point(x,y+cvRound(90*t*t)),Point(x,y+4+cvRound(90*t*t)),Scalar::all(30));
        }
    assert(bend(luminance(text))>60);
    scan_tools::apply(text,"bookcurve",true);
    assert(std::abs(bend(luminance(text)))<20);

    Mat sheet=paper.clone();
    for(int j=0;j<sheet.rows;++j) sheet.row(j).setTo(Scalar::all(135+j/5));
    scan_tools::apply(sheet,"deshadow",true);
    assert(sheet.at<Vec3b>(50,100)[0]>215);
    scan_tools::apply(paper,"cleanpaper",true);
    assert(paper.at<Vec3b>(60,60)[0]==255);

    Mat table=paper.clone();
    for(int i=50;i<=350;i+=100) {
        line(table,{50,i},{350,i},Scalar::all(140),2);
        line(table,{i,50},{i,350},Scalar::all(140),2);
    }
    assert(countNonZero(grid(luminance(paper)))==0);
    scan_tools::apply(table,"tablegrid",true);
    assert(table.at<Vec3b>(50,200)[0]<100);

    Mat hand=paper.clone();
    ellipse(hand,{0,250},{70,32},0,0,360,Scalar(205,142,108),FILLED);
    circle(hand,{300,200},24,Scalar(205,142,108),FILLED);
    rectangle(hand,Rect(0,40,90,40),Scalar(205,142,108),FILLED);
    line(hand,{71,245},{71,255},Scalar::all(20));
    scan_tools::apply(hand,"fingerfix",true);
    assert(hand.at<Vec3b>(55,25)[2]==108);
    assert(hand.at<Vec3b>(250,71)[2]==20);
    assert(hand.at<Vec3b>(250,30)[2]>200);
    assert(hand.at<Vec3b>(200,300)[2]==108);

    Mat corner=paper.clone();
    ellipse(corner,{32,429},{38,66},0,0,360,Scalar(205,142,108),FILLED);
    circle(corner,{32,420},6,Scalar::all(20),FILLED);
    rectangle(corner,Rect(570,0,70,80),Scalar(205,142,108),FILLED);
    scan_tools::apply(corner,"fingerfix",true);
    assert(corner.at<Vec3b>(430,20)[2]>200);
    assert(corner.at<Vec3b>(420,32)[2]==20);
    assert(corner.at<Vec3b>(20,590)[2]==108);

    Mat edge(160,160,CV_8UC4,Scalar(70,70,70,203));
    edge.colRange(80,160).setTo(Scalar(170,170,170,203));
    scan_tools::apply(edge,"smartzoom",true);
    assert(edge.at<Vec4b>(50,80)[0]>170);
    for(auto id: {"bookspine","bookcurve","cleanpaper","deshadow","tablegrid","fingerfix","smartzoom"}) {
        scan_tools::apply(edge,id,true);
        Mat alpha;
        extractChannel(edge,alpha,3);
        assert(countNonZero(alpha!=203)==0);
    }
    assert(!scan_tools::apply(edge,"unknown",true));
    std::cout<<"Scan tools checks passed\n";
}
