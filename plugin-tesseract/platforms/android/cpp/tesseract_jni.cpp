// JNI bridge for com.akylas.tesseract.TesseractOcr
#include <android/bitmap.h>
#include <jni.h>

#include <DocumentOCR.h>
#include <functional>
#include <optional>
#include <string>

static void throwJava(JNIEnv *env, const char *className, const char *message)
{
    jclass exceptionClass = env->FindClass(className);
    if (exceptionClass)
    {
        env->ThrowNew(exceptionClass, message);
    }
}

// ARGB_8888 / RGB_565 bitmap -> RGBA, like the other plugin does
static bool bitmapToMat(JNIEnv *env, jobject bitmap, cv::Mat &rgba)
{
    AndroidBitmapInfo info;
    void *pixels = nullptr;
    if (AndroidBitmap_getInfo(env, bitmap, &info) < 0 || AndroidBitmap_lockPixels(env, bitmap, &pixels) < 0 || pixels == nullptr)
    {
        throwJava(env, "java/lang/Exception", "Failed to access bitmap pixels");
        return false;
    }
    if (info.format == ANDROID_BITMAP_FORMAT_RGBA_8888)
    {
        cv::Mat(info.height, info.width, CV_8UC4, pixels, info.stride).copyTo(rgba);
    }
    else
    {
        cv::cvtColor(cv::Mat(info.height, info.width, CV_8UC2, pixels, info.stride), rgba, cv::COLOR_BGR5652RGBA);
    }
    AndroidBitmap_unlockPixels(env, bitmap);
    return true;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_akylas_tesseract_TesseractOcr_nativeOCR(JNIEnv *env, jclass, jobject srcBitmap, jstring options, jobject progressInterface)
{
    cv::Mat image;
    if (!bitmapToMat(env, srcBitmap, image))
    {
        return nullptr;
    }
    std::string optionsJson;
    if (options != nullptr)
    {
        const char *chars = env->GetStringUTFChars(options, nullptr);
        optionsJson = chars;
        env->ReleaseStringUTFChars(options, chars);
    }
    std::optional<std::function<void(int)>> progressLambda;
    if (progressInterface != nullptr)
    {
        jmethodID onProgress = env->GetMethodID(env->GetObjectClass(progressInterface), "onProgress", "(I)V");
        progressLambda = [&](int progress) { env->CallVoidMethod(progressInterface, onProgress, progress); };
    }
    try
    {
        return env->NewStringUTF(detector::DocumentOCR::detectText(image, optionsJson, progressLambda).c_str());
    }
    catch (const std::exception &exception)
    {
        throwJava(env, "java/lang/RuntimeException", exception.what());
        return nullptr;
    }
}
