#pragma once

#include <memory>
#include <string>
#include <vector>

namespace MNN {
class Interpreter;
class Session;
} // namespace MNN

namespace mnn {

struct ModelConfig {
    int numThreads = 4;
    // when not empty: run on these cores only (numThreads is ignored). Big.LITTLE phones are slower with threads on the little cores
    std::vector<int> cpuCoreIds;
    // lets MNN use fp16 kernels on armv8.2 (Precision_Low), faster but less precise
    bool fp16 = false;
};

// Ids of the fast cores of a big.LITTLE phone: cpu_capacity at least half of the best one, 2 to `maxCount` cores. Empty when the
// system does not tell or when all cores are alike. On a Dimensity 900 (2 x A78 + 6 x A55) 2 threads on the big
// cores took 3.1 s per form, 4 unbound threads 5.3 s: the little cores make the big ones wait.
// iOS cannot pin threads and runs faster on all the cores (see the .cpp): the ids are 0..hw.ncpu-1, only their count is used
std::vector<int> performanceCoreIds(int maxCount = 4);

// One MNN model with a single input and a single output, both float NCHW,
// whose input shape can change on every call (PP-OCR det and rec).
class Model {
public:
    Model(const std::string &path, const ModelConfig &config = {});
    ~Model();
    Model(const Model &) = delete;
    Model &operator=(const Model &) = delete;

    bool ok() const { return session_ != nullptr; }
    const std::string &error() const { return error_; }

    // `inputShape` is NCHW and `input` holds its elements. `outputShape` receives the output shape.
    // Empty result and `error()` set on failure.
    std::vector<float> run(const float *input, const std::vector<int> &inputShape, std::vector<int> &outputShape);

private:
    std::unique_ptr<MNN::Interpreter> interpreter_;
    MNN::Session *session_ = nullptr;
    std::string error_;
};

} // namespace mnn
