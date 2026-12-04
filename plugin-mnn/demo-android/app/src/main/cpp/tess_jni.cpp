// Tesseract as plugin-nativeprocessor calls it (cpp/src/DocumentOCR.cpp, `detectTextImpl` with the options of app/services/ocr.ts:
// detectContours 0, iteratorLevel 2, trim false), to time it on a phone next to PP-OCR. JNI for com.akylas.mnnocrdemo.TessEngine
#include <android/bitmap.h>
#include <jni.h>
#include <tesseract/baseapi.h>

#include <algorithm>
#include <chrono>
#include <memory>
#include <opencv2/imgproc.hpp>
#include <string>
#include <vector>

namespace {

struct Block {
    std::string text;
    float confidence; // 0..100
    int x, y, width, height;
};

struct Timings {
    double prepMs = 0;
    double initMs = 0;
    double recognizeMs = 0;
};

double since(std::chrono::steady_clock::time_point start) { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count(); }

void throwJava(JNIEnv *env, const char *className, const std::string &message) {
    jclass exceptionClass = env->FindClass(className);
    if (exceptionClass) {
        env->ThrowNew(exceptionClass, message.c_str());
    }
}

std::string toString(JNIEnv *env, jstring value) {
    const char *chars = env->GetStringUTFChars(value, nullptr);
    std::string result(chars);
    env->ReleaseStringUTFChars(value, chars);
    return result;
}

jbyteArray toBytes(JNIEnv *env, const std::string &value) {
    jbyteArray bytes = env->NewByteArray(static_cast<jsize>(value.size()));
    env->SetByteArrayRegion(bytes, 0, static_cast<jsize>(value.size()), reinterpret_cast<const jbyte *>(value.data()));
    return bytes;
}

// DocumentOCR.cpp `isRepetitive`
bool isRepetitive(const std::string &text) {
    int count = 0;
    for (const char character : text) {
        if (character == 'i' || character == 'l' || character == 'I') {
            count++;
        }
    }
    return count > (static_cast<int>(text.size()) + 1) / 2;
}

std::string trim(const std::string &text) {
    const char *whitespace = " \t\n\r\f\v";
    const size_t first = text.find_first_not_of(whitespace);
    if (first == std::string::npos) {
        return "";
    }
    return text.substr(first, text.find_last_not_of(whitespace) - first + 1);
}

// DocumentOCR::detectTextImpl for a whole image (detectContours 0): adaptive threshold (339, 47), 15 px white border, one api per call
bool recognizeImage(const cv::Mat &image, const std::string &dataPath, const std::string &language, std::vector<Block> &blocks, Timings &timings, std::string &error) {
    auto start = std::chrono::steady_clock::now();
    cv::Mat binary;
    cv::cvtColor(image, binary, image.channels() == 4 ? cv::COLOR_RGBA2GRAY : cv::COLOR_BGR2GRAY);
    cv::adaptiveThreshold(binary, binary, 255, cv::ADAPTIVE_THRESH_GAUSSIAN_C, cv::THRESH_BINARY_INV, 339, 47);
    cv::bitwise_not(binary, binary);
    cv::copyMakeBorder(binary, binary, 15, 15, 15, 15, cv::BORDER_CONSTANT, cv::Scalar(255));
    timings.prepMs += since(start);

    start = std::chrono::steady_clock::now();
    tesseract::TessBaseAPI api;
    if (api.Init(dataPath.c_str(), language.c_str(), tesseract::OEM_DEFAULT) != 0) {
        error = "cannot init tesseract with " + language + " in " + dataPath;
        return false;
    }
    api.SetPageSegMode(tesseract::PSM_AUTO);
    api.SetVariable("user_defined_dpi", "300");
    timings.initMs += since(start);

    start = std::chrono::steady_clock::now();
    api.SetImage(binary.data, binary.cols, binary.rows, binary.channels(), static_cast<int>(binary.step1()));
    api.Recognize(nullptr);
    const tesseract::PageIteratorLevel level = tesseract::RIL_TEXTLINE;
    std::unique_ptr<tesseract::ResultIterator> iterator(api.GetIterator());
    if (iterator) {
        do {
            const float confidence = iterator->Confidence(level);
            if (confidence == 0) {
                continue;
            }
            std::unique_ptr<const char[]> word(iterator->GetUTF8Text(level));
            if (!word) {
                continue;
            }
            const std::string text(word.get());
            const size_t size = text.size();
            if (size < 2 || confidence < 51 || (size == 2 && text[0] == text[1]) || (size < 4 && confidence < 60) || isRepetitive(text)) {
                continue;
            }
            const std::string trimmed = trim(text);
            if (trimmed.empty()) {
                continue;
            }
            int left, top, right, bottom;
            iterator->BoundingBox(level, &left, &top, &right, &bottom);
            // the box is in the bordered image
            blocks.push_back({trimmed, confidence, left - 15, top - 15, right - left, bottom - top});
        } while (iterator->Next(level));
    }
    api.End();
    timings.recognizeMs += since(start);
    return true;
}

} // namespace

// RGBA_8888 bitmap -> OCR result like the PP-OCR bridge: a box is its own quad, detMs is the preprocessing, recMs the init + recognition of tesseract
extern "C" JNIEXPORT jobject JNICALL Java_com_akylas_mnnocrdemo_TessEngine_nativeRecognize(JNIEnv *env, jobject, jstring dataPath, jstring language, jobject bitmap) {
    AndroidBitmapInfo info;
    if (AndroidBitmap_getInfo(env, bitmap, &info) != ANDROID_BITMAP_RESULT_SUCCESS || info.format != ANDROID_BITMAP_FORMAT_RGBA_8888) {
        throwJava(env, "java/lang/IllegalArgumentException", "bitmap must be ARGB_8888");
        return nullptr;
    }
    void *pixels = nullptr;
    if (AndroidBitmap_lockPixels(env, bitmap, &pixels) != ANDROID_BITMAP_RESULT_SUCCESS || !pixels) {
        throwJava(env, "java/lang/IllegalStateException", "cannot lock bitmap pixels");
        return nullptr;
    }
    const cv::Mat rgba(static_cast<int>(info.height), static_cast<int>(info.width), CV_8UC4, pixels, info.stride);
    const std::string data = toString(env, dataPath);
    const std::string lang = toString(env, language);
    std::vector<Block> blocks;
    Timings timings;
    std::string error;
    bool ok;
    try {
        ok = recognizeImage(rgba, data, lang, blocks, timings, error);
        // DocumentOCR::detectText: nothing found, try the inverted image
        if (ok && blocks.empty()) {
            cv::Mat inverted;
            cv::bitwise_not(rgba, inverted);
            ok = recognizeImage(inverted, data, lang, blocks, timings, error);
        }
    } catch (const std::exception &exception) {
        ok = false;
        error = exception.what();
    }
    AndroidBitmap_unlockPixels(env, bitmap);
    if (!ok) {
        throwJava(env, "java/lang/IllegalStateException", error);
        return nullptr;
    }

    jclass lineClass = env->FindClass("com/akylas/mnnocrdemo/OcrLine");
    jmethodID lineConstructor = env->GetMethodID(lineClass, "<init>", "([BF[F[I)V");
    jobjectArray lineArray = env->NewObjectArray(static_cast<jsize>(blocks.size()), lineClass, nullptr);
    for (size_t index = 0; index < blocks.size(); index++) {
        const Block &block = blocks[index];
        const float left = static_cast<float>(block.x), top = static_cast<float>(block.y);
        const float right = static_cast<float>(block.x + block.width), bottom = static_cast<float>(block.y + block.height);
        const float quad[8] = {left, top, right, top, right, bottom, left, bottom};
        const jint box[4] = {block.x, block.y, block.width, block.height};
        jfloatArray quadArray = env->NewFloatArray(8);
        env->SetFloatArrayRegion(quadArray, 0, 8, quad);
        jintArray boxArray = env->NewIntArray(4);
        env->SetIntArrayRegion(boxArray, 0, 4, box);
        jbyteArray text = toBytes(env, block.text);
        // 0..1 like the PP-OCR confidence
        jobject lineObject = env->NewObject(lineClass, lineConstructor, text, block.confidence / 100.f, quadArray, boxArray);
        env->SetObjectArrayElement(lineArray, static_cast<jsize>(index), lineObject);
        env->DeleteLocalRef(lineObject);
        env->DeleteLocalRef(text);
        env->DeleteLocalRef(quadArray);
        env->DeleteLocalRef(boxArray);
    }
    jclass resultClass = env->FindClass("com/akylas/mnnocrdemo/OcrResult");
    jmethodID resultConstructor = env->GetMethodID(resultClass, "<init>", "([Lcom/akylas/mnnocrdemo/OcrLine;DDIID)V");
    return env->NewObject(resultClass, resultConstructor, lineArray, timings.prepMs, timings.initMs + timings.recognizeMs, static_cast<jint>(blocks.size()), 0, timings.initMs);
}
