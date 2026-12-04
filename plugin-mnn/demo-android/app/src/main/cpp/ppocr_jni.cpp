// JNI bridge for com.akylas.mnnocrdemo.OcrEngine
#include <android/bitmap.h>
#include <jni.h>

#include <memory>
#include <sstream>
#include <opencv2/imgproc.hpp>
#include <string>

#include "PPOcr.h"

#define EXPORT(returnType, name) extern "C" JNIEXPORT returnType JNICALL Java_com_akylas_mnnocrdemo_OcrEngine_##name

namespace {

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

// RGBA_8888 bitmap (rows are `stride` bytes apart) -> packed RGB
bool bitmapToRgb(JNIEnv *env, jobject bitmap, cv::Mat &rgb) {
    AndroidBitmapInfo info;
    if (AndroidBitmap_getInfo(env, bitmap, &info) != ANDROID_BITMAP_RESULT_SUCCESS || info.format != ANDROID_BITMAP_FORMAT_RGBA_8888) {
        throwJava(env, "java/lang/IllegalArgumentException", "bitmap must be ARGB_8888");
        return false;
    }
    void *pixels = nullptr;
    if (AndroidBitmap_lockPixels(env, bitmap, &pixels) != ANDROID_BITMAP_RESULT_SUCCESS || !pixels) {
        throwJava(env, "java/lang/IllegalStateException", "cannot lock bitmap pixels");
        return false;
    }
    const cv::Mat rgba(static_cast<int>(info.height), static_cast<int>(info.width), CV_8UC4, pixels, info.stride);
    cv::cvtColor(rgba, rgb, cv::COLOR_RGBA2RGB);
    AndroidBitmap_unlockPixels(env, bitmap);
    return true;
}

jbyteArray toBytes(JNIEnv *env, const std::string &value) {
    jbyteArray bytes = env->NewByteArray(static_cast<jsize>(value.size()));
    env->SetByteArrayRegion(bytes, 0, static_cast<jsize>(value.size()), reinterpret_cast<const jbyte *>(value.data()));
    return bytes;
}

} // namespace

EXPORT(jlong, nativeCreate)(JNIEnv *env, jobject, jstring det, jstring rec, jstring dict, jint detMaxSide, jint threads, jstring cores, jboolean fp16, jboolean fixRotation, jfloat binThresh, jfloat boxThresh,
                            jfloat unclipRatio, jfloat dropScore) {
    ppocr::Options options;
    options.detMaxSide = detMaxSide;
    options.numThreads = threads;
    std::stringstream coreList(toString(env, cores));
    for (std::string core; std::getline(coreList, core, ',');) {
        options.cpuCoreIds.push_back(std::atoi(core.c_str()));
    }
    options.fp16 = fp16;
    options.fixRotation = fixRotation;
    options.binThresh = binThresh;
    options.boxThresh = boxThresh;
    options.unclipRatio = unclipRatio;
    options.dropScore = dropScore;
    auto engine = std::make_unique<ppocr::Engine>(toString(env, det), toString(env, rec), toString(env, dict), options);
    if (!engine->ok()) {
        throwJava(env, "java/lang/IllegalStateException", engine->error());
        return 0;
    }
    return reinterpret_cast<jlong>(engine.release());
}

EXPORT(void, nativeDestroy)(JNIEnv *, jobject, jlong handle) { delete reinterpret_cast<ppocr::Engine *>(handle); }

EXPORT(jobject, nativeRecognize)(JNIEnv *env, jobject, jlong handle, jobject bitmap) {
    auto *engine = reinterpret_cast<ppocr::Engine *>(handle);
    cv::Mat rgb;
    if (!bitmapToRgb(env, bitmap, rgb)) {
        return nullptr;
    }
    ppocr::Timings timings;
    std::vector<ppocr::Line> lines;
    try {
        lines = engine->recognize(rgb, &timings);
    } catch (const std::exception &exception) {
        throwJava(env, "java/lang/RuntimeException", exception.what());
        return nullptr;
    }
    if (!engine->ok()) {
        throwJava(env, "java/lang/IllegalStateException", engine->error());
        return nullptr;
    }

    // text goes through bytes: JNI strings are modified UTF-8, which cannot hold 4 byte characters
    jclass lineClass = env->FindClass("com/akylas/mnnocrdemo/OcrLine");
    jmethodID lineConstructor = env->GetMethodID(lineClass, "<init>", "([BF[F[I)V");
    jobjectArray lineArray = env->NewObjectArray(static_cast<jsize>(lines.size()), lineClass, nullptr);
    for (size_t index = 0; index < lines.size(); index++) {
        const ppocr::Line &line = lines[index];
        const float quad[8] = {line.quad[0].x, line.quad[0].y, line.quad[1].x, line.quad[1].y, line.quad[2].x, line.quad[2].y, line.quad[3].x, line.quad[3].y};
        const jint box[4] = {line.box.x, line.box.y, line.box.width, line.box.height};
        jfloatArray quadArray = env->NewFloatArray(8);
        env->SetFloatArrayRegion(quadArray, 0, 8, quad);
        jintArray boxArray = env->NewIntArray(4);
        env->SetIntArrayRegion(boxArray, 0, 4, box);
        jbyteArray text = toBytes(env, line.text);
        jobject lineObject = env->NewObject(lineClass, lineConstructor, text, line.confidence, quadArray, boxArray);
        env->SetObjectArrayElement(lineArray, static_cast<jsize>(index), lineObject);
        env->DeleteLocalRef(lineObject);
        env->DeleteLocalRef(text);
        env->DeleteLocalRef(quadArray);
        env->DeleteLocalRef(boxArray);
    }
    jclass resultClass = env->FindClass("com/akylas/mnnocrdemo/OcrResult");
    jmethodID resultConstructor = env->GetMethodID(resultClass, "<init>", "([Lcom/akylas/mnnocrdemo/OcrLine;DDII)V");
    return env->NewObject(resultClass, resultConstructor, lineArray, timings.detMs, timings.recMs, timings.detectedBoxes, timings.rotation);
}
