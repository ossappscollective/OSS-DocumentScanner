// JNI bridge for com.akylas.mnn.MNNOcr
#include <android/bitmap.h>
#include <jni.h>

#include <cmath>
#include <memory>
#include <opencv2/imgproc.hpp>
#include <string>

#include "PPOcr.h"
#include "PPOcrJson.h"

#define EXPORT(returnType, name) extern "C" JNIEXPORT returnType JNICALL Java_com_akylas_mnn_MNNOcr_##name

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

} // namespace

// threads, fp16 and fixRotation: -1 keeps the ppocr::Options default, a NaN float too
EXPORT(jlong, nativeCreate)(JNIEnv *env, jobject, jstring det, jstring rec, jstring dict, jint detMaxSide, jint threads, jint fp16, jint fixRotation, jfloat binThresh, jfloat boxThresh,
                            jfloat unclipRatio, jfloat dropScore) {
    ppocr::Options options;
    options.detMaxSide = detMaxSide;
    if (threads >= 0) options.numThreads = threads;
    if (fp16 >= 0) options.fp16 = fp16 != 0;
    if (fixRotation >= 0) options.fixRotation = fixRotation != 0;
    if (!std::isnan(binThresh)) options.binThresh = binThresh;
    if (!std::isnan(boxThresh)) options.boxThresh = boxThresh;
    if (!std::isnan(unclipRatio)) options.unclipRatio = unclipRatio;
    if (!std::isnan(dropScore)) options.dropScore = dropScore;
    try {
        auto engine = std::make_unique<ppocr::Engine>(toString(env, det), toString(env, rec), toString(env, dict), options);
        if (!engine->ok()) {
            throwJava(env, "java/lang/IllegalStateException", engine->error());
            return 0;
        }
        return reinterpret_cast<jlong>(engine.release());
    } catch (const std::exception &exception) {
        throwJava(env, "java/lang/RuntimeException", exception.what());
        return 0;
    }
}

EXPORT(void, nativeDestroy)(JNIEnv *, jobject, jlong handle) { delete reinterpret_cast<ppocr::Engine *>(handle); }

// UTF-8 JSON bytes (ppocr::toJson): JNI strings are modified UTF-8, which cannot hold 4 byte characters
EXPORT(jbyteArray, nativeRecognize)(JNIEnv *env, jobject, jlong handle, jobject bitmap) {
    auto *engine = reinterpret_cast<ppocr::Engine *>(handle);
    cv::Mat rgb;
    if (!bitmapToRgb(env, bitmap, rgb)) {
        return nullptr;
    }
    std::string json;
    try {
        ppocr::Timings timings;
        const std::vector<ppocr::Line> lines = engine->recognize(rgb, &timings);
        if (!engine->ok()) {
            throwJava(env, "java/lang/IllegalStateException", engine->error());
            return nullptr;
        }
        json = ppocr::toJson(lines, timings, rgb.cols, rgb.rows);
    } catch (const std::exception &exception) {
        throwJava(env, "java/lang/RuntimeException", exception.what());
        return nullptr;
    }
    jbyteArray bytes = env->NewByteArray(static_cast<jsize>(json.size()));
    env->SetByteArrayRegion(bytes, 0, static_cast<jsize>(json.size()), reinterpret_cast<const jbyte *>(json.data()));
    return bytes;
}
