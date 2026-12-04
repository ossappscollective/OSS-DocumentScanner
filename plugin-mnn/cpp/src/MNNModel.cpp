#include "MNNModel.h"

#include <MNN/Interpreter.hpp>
#include <MNN/Tensor.hpp>
#include <algorithm>
#include <cstring>
#include <fstream>
#include <numeric>

#if defined(__APPLE__)
#include <TargetConditionals.h>
#include <sys/sysctl.h>
#if TARGET_OS_IPHONE
#define MNN_OCR_IOS 1
#endif
#endif

namespace mnn {

std::vector<int> performanceCoreIds(int maxCount) {
#ifdef MNN_OCR_IOS
    // Threads cannot be pinned on iOS and, unlike on Android, using every core is the fastest: on an iPhone 12 (2 P + 4 E cores)
    // 6 threads took 15% less than 2 (the P cores count, hw.perflevel0.physicalcpu) and 4 about 8% less. Only the count is used
    (void)maxCount;
    int cores = 0;
    size_t size = sizeof(cores);
    if (sysctlbyname("hw.ncpu", &cores, &size, nullptr, 0) != 0 || cores < 2) {
        return {};
    }
    std::vector<int> ids(cores);
    std::iota(ids.begin(), ids.end(), 0);
    return ids;
#else
    std::vector<int> capacities;
    for (int core = 0;; core++) {
        std::ifstream file("/sys/devices/system/cpu/cpu" + std::to_string(core) + "/cpu_capacity");
        int capacity = 0;
        if (!(file >> capacity)) {
            break;
        }
        capacities.push_back(capacity);
    }
    if (capacities.empty()) {
        return {};
    }
    const int best = *std::max_element(capacities.begin(), capacities.end());
    const int worst = *std::min_element(capacities.begin(), capacities.end());
    if (best == worst) {
        return {};
    }
    std::vector<int> byCapacity(capacities.size());
    std::iota(byCapacity.begin(), byCapacity.end(), 0);
    std::stable_sort(byCapacity.begin(), byCapacity.end(), [&](int left, int right) { return capacities[left] > capacities[right]; });
    std::vector<int> ids;
    for (const int core : byCapacity) {
        const bool fastEnough = capacities[core] * 2 >= best;
        if (static_cast<int>(ids.size()) < maxCount && (fastEnough || ids.size() < 2)) {
            ids.push_back(core);
        }
    }
    std::sort(ids.begin(), ids.end());
    return ids;
#endif
}

Model::Model(const std::string &path, const ModelConfig &config) {
    interpreter_.reset(MNN::Interpreter::createFromFile(path.c_str()));
    if (!interpreter_) {
        error_ = "cannot load model " + path;
        return;
    }
    MNN::ScheduleConfig schedule;
    // CPU only: some Adreno OpenCL drivers crash, and OCR is a batch job
    schedule.type = MNN_FORWARD_CPU;
    schedule.numThread = config.numThreads;
    if (!config.cpuCoreIds.empty()) {
#ifndef MNN_OCR_IOS
        std::vector<int> coreIds = config.cpuCoreIds;
        interpreter_->setSessionHint(MNN::Interpreter::CPU_CORE_IDS, coreIds.data(), coreIds.size());
#endif
        schedule.numThread = static_cast<int>(config.cpuCoreIds.size());
    }
    MNN::BackendConfig backend;
    backend.power = MNN::BackendConfig::Power_High;
    backend.memory = MNN::BackendConfig::Memory_Low;
    backend.precision = config.fp16 ? MNN::BackendConfig::Precision_Low : MNN::BackendConfig::Precision_Normal;
    schedule.backendConfig = &backend;
    session_ = interpreter_->createSession(schedule);
    if (!session_) {
        error_ = "cannot create session for " + path;
    }
}

Model::~Model() = default;

std::vector<float> Model::run(const float *input, const std::vector<int> &inputShape, std::vector<int> &outputShape) {
    error_.clear();
    if (!session_) {
        error_ = "model not loaded";
        return {};
    }
    MNN::Tensor *inputTensor = interpreter_->getSessionInput(session_, nullptr);
    interpreter_->resizeTensor(inputTensor, inputShape);
    interpreter_->resizeSession(session_);
    // the tensor can be reallocated by the resize
    inputTensor = interpreter_->getSessionInput(session_, nullptr);

    // the data goes through a host tensor in NCHW: reading the device tensor directly
    // returns MNN's packed layout
    MNN::Tensor inputHost(inputTensor, MNN::Tensor::CAFFE);
    size_t count = 1;
    for (int dim : inputShape) {
        count *= static_cast<size_t>(dim);
    }
    if (static_cast<size_t>(inputHost.elementSize()) != count) {
        error_ = "input size mismatch";
        return {};
    }
    std::memcpy(inputHost.host<float>(), input, count * sizeof(float));
    inputTensor->copyFromHostTensor(&inputHost);

    if (interpreter_->runSession(session_) != MNN::NO_ERROR) {
        error_ = "runSession failed";
        return {};
    }
    MNN::Tensor *outputTensor = interpreter_->getSessionOutput(session_, nullptr);
    outputShape = outputTensor->shape();
    MNN::Tensor outputHost(outputTensor, MNN::Tensor::CAFFE);
    outputTensor->copyToHostTensor(&outputHost);
    const float *data = outputHost.host<float>();
    return std::vector<float>(data, data + outputHost.elementSize());
}

} // namespace mnn
