// Windows x64. Call all four exports on the thread that owns the current WGL context.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <GL/gl.h>
#include <cuda.h>
#include <cudaGL.h>
#include <nvEncodeAPI.h>
#include <stdio.h>

namespace {
constexpr unsigned depth = 5;
// Little-endian RGBA bytes form an ABGR word.
constexpr auto format = NV_ENC_BUFFER_FORMAT_ABGR;

struct Slot {
    CUdeviceptr pixels;
    size_t pitch;
    NV_ENC_REGISTERED_PTR registration;
    NV_ENC_INPUT_PTR mapped;
    NV_ENC_OUTPUT_PTR output;
};

struct Session {
    HMODULE library;
    NV_ENCODE_API_FUNCTION_LIST api;
    void *encoder;
    CUcontext context;
    CUgraphicsResource texture;
    HANDLE file;
    unsigned width, height;
    Slot slots[depth];
    uint64_t submitted, written;
    bool pending;
};

thread_local Session s;
thread_local char error[512];

int fail(const char *action, int code = 0, const char *detail = nullptr) {
    if (!error[0]) snprintf(error, sizeof(error), "%s (%d) %s", action, code, detail ? detail : "");
    return -1;
}

int cudaError(const char *action, CUresult code) {
    const char *detail = nullptr;
    cuGetErrorString(code, &detail);
    return fail(action, code, detail);
}

#define CUDA(call) do { CUresult r = (call); if (r != CUDA_SUCCESS) return cudaError(#call, r); } while (0)
#define NV(call) do { NVENCSTATUS r = s.api.call; if (r != NV_ENC_SUCCESS) \
    return fail(#call, r, s.encoder ? s.api.nvEncGetLastErrorString(s.encoder) : nullptr); } while (0)

int start(unsigned texture, unsigned fps, unsigned bitrate) {
    CUDA(cuInit(0));
    CUdevice device;
    unsigned count = 0;
    CUDA(cuGLGetDevices(&count, &device, 1, CU_GL_DEVICE_LIST_CURRENT_FRAME));
    if (!count) return fail("No CUDA device for the current WGL context");
    CUDA(cuCtxCreate(&s.context, CU_CTX_SCHED_AUTO, device));
    CUDA(cuGraphicsGLRegisterImage(&s.texture, texture, GL_TEXTURE_2D, CU_GRAPHICS_REGISTER_FLAGS_READ_ONLY));

    s.library = LoadLibraryExW(L"nvEncodeAPI64.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!s.library) return fail("Load nvEncodeAPI64.dll", GetLastError());
    auto create = reinterpret_cast<decltype(&NvEncodeAPICreateInstance)>(
        GetProcAddress(s.library, "NvEncodeAPICreateInstance"));
    if (!create) return fail("Find NvEncodeAPICreateInstance", GetLastError());
    s.api.version = NV_ENCODE_API_FUNCTION_LIST_VER;
    NVENCSTATUS result = create(&s.api);
    if (result != NV_ENC_SUCCESS) return fail("NvEncodeAPICreateInstance", result);
    NV_ENC_OPEN_ENCODE_SESSION_EX_PARAMS open = {};
    open.version = NV_ENC_OPEN_ENCODE_SESSION_EX_PARAMS_VER;
    open.apiVersion = NVENCAPI_VERSION;
    open.deviceType = NV_ENC_DEVICE_TYPE_CUDA;
    open.device = s.context;
    NV(nvEncOpenEncodeSessionEx(&open, &s.encoder));

    NV_ENC_INITIALIZE_PARAMS init = {};
    init.version = NV_ENC_INITIALIZE_PARAMS_VER;
    init.encodeGUID = NV_ENC_CODEC_H264_GUID;
    init.presetGUID = NV_ENC_PRESET_P5_GUID;
    init.tuningInfo = NV_ENC_TUNING_INFO_HIGH_QUALITY;
    init.encodeWidth = init.darWidth = s.width;
    init.encodeHeight = init.darHeight = s.height;
    init.frameRateNum = fps;
    init.frameRateDen = 1;
    init.enablePTD = 1;
    NV_ENC_PRESET_CONFIG preset = {};
    preset.version = NV_ENC_PRESET_CONFIG_VER;
    auto &config = preset.presetCfg;
    config.version = NV_ENC_CONFIG_VER;
    NV(nvEncGetEncodePresetConfigEx(s.encoder, init.encodeGUID, init.presetGUID, init.tuningInfo, &preset));
    config.profileGUID = NV_ENC_H264_PROFILE_HIGH_GUID;
    config.gopLength = 120;
    config.frameIntervalP = 1;
    auto &rc = config.rcParams;
    rc.rateControlMode = NV_ENC_PARAMS_RC_VBR;
    rc.averageBitRate = bitrate;
    rc.maxBitRate = bitrate * 2;
    rc.enableLookahead = 0;
    rc.lookaheadDepth = 0;
    rc.enableAQ = 1;
    auto &avc = config.encodeCodecConfig.h264Config;
    avc.level = NV_ENC_LEVEL_AUTOSELECT;
    avc.idrPeriod = config.gopLength;
    avc.repeatSPSPPS = 1;
    avc.outputAUD = 1;
    auto &vui = avc.h264VUIParameters;
    vui.videoSignalTypePresentFlag = 1;
    vui.videoFullRangeFlag = 0;
    vui.colourDescriptionPresentFlag = 1;
    vui.colourPrimaries = NV_ENC_VUI_COLOR_PRIMARIES_BT709;
    vui.transferCharacteristics = NV_ENC_VUI_TRANSFER_CHARACTERISTIC_SRGB;
    vui.colourMatrix = NV_ENC_VUI_MATRIX_COEFFS_BT709;
    init.encodeConfig = &config;
    NV(nvEncInitializeEncoder(s.encoder, &init));

    for (Slot &slot : s.slots) {
        CUDA(cuMemAllocPitch(&slot.pixels, &slot.pitch, s.width * 4, s.height, 16));
        NV_ENC_REGISTER_RESOURCE reg = {};
        reg.version = NV_ENC_REGISTER_RESOURCE_VER;
        reg.resourceType = NV_ENC_INPUT_RESOURCE_TYPE_CUDADEVICEPTR;
        reg.resourceToRegister = reinterpret_cast<void *>(slot.pixels);
        reg.width = s.width;
        reg.height = s.height;
        reg.pitch = static_cast<unsigned>(slot.pitch);
        reg.bufferFormat = format;
        NV(nvEncRegisterResource(s.encoder, &reg));
        slot.registration = reg.registeredResource;
        NV_ENC_CREATE_BITSTREAM_BUFFER buffer = {};
        buffer.version = NV_ENC_CREATE_BITSTREAM_BUFFER_VER;
        NV(nvEncCreateBitstreamBuffer(s.encoder, &buffer));
        slot.output = buffer.bitstreamBuffer;
    }
    return 0;
}

int drain() {
    Slot &slot = s.slots[s.written % depth];
    NV_ENC_LOCK_BITSTREAM lock = {};
    lock.version = NV_ENC_LOCK_BITSTREAM_VER;
    lock.outputBitstream = slot.output;
    NV(nvEncLockBitstream(s.encoder, &lock));
    DWORD size = lock.bitstreamSizeInBytes, bytes = 0;
    if (!size || !WriteFile(s.file, lock.bitstreamBufferPtr, size, &bytes, nullptr) || bytes != size)
        fail("Write H.264 bitstream", GetLastError());
    NV(nvEncUnlockBitstream(s.encoder, slot.output));
    NV(nvEncUnmapInputResource(s.encoder, slot.mapped));
    slot.mapped = nullptr;
    ++s.written;
    return error[0] ? -1 : 0;
}

// Let the CPU prepare the next frame while the previous GPU copy finishes.
int submit() {
    Slot &slot = s.slots[s.submitted % depth];
    CUDA(cuStreamSynchronize(nullptr));

    NV_ENC_MAP_INPUT_RESOURCE input = {};
    input.version = NV_ENC_MAP_INPUT_RESOURCE_VER;
    input.registeredResource = slot.registration;
    NV(nvEncMapInputResource(s.encoder, &input));
    slot.mapped = input.mappedResource;
    NV_ENC_PIC_PARAMS pic = {};
    pic.version = NV_ENC_PIC_PARAMS_VER;
    pic.pictureStruct = NV_ENC_PIC_STRUCT_FRAME;
    pic.inputWidth = s.width;
    pic.inputHeight = s.height;
    pic.inputPitch = static_cast<unsigned>(slot.pitch);
    pic.inputTimeStamp = s.submitted;
    pic.inputDuration = 1;
    pic.inputBuffer = slot.mapped;
    pic.bufferFmt = format;
    pic.outputBitstream = slot.output;
    NV(nvEncEncodePicture(s.encoder, &pic));
    ++s.submitted;
    s.pending = false;
    return 0;
}

int finish() {
    if (s.pending && !error[0]) submit();
    NV_ENC_PIC_PARAMS eos = {};
    eos.version = NV_ENC_PIC_PARAMS_VER;
    eos.encodePicFlags = NV_ENC_PIC_FLAG_EOS;
    NV(nvEncEncodePicture(s.encoder, &eos));
    while (s.written < s.submitted) if (drain()) return -1;
    return 0;
}

void release() {
    for (Slot &slot : s.slots) {
        if (slot.mapped) s.api.nvEncUnmapInputResource(s.encoder, slot.mapped);
        if (slot.output) s.api.nvEncDestroyBitstreamBuffer(s.encoder, slot.output);
        if (slot.registration) s.api.nvEncUnregisterResource(s.encoder, slot.registration);
        if (slot.pixels) cuMemFree(slot.pixels);
    }
    if (s.encoder) s.api.nvEncDestroyEncoder(s.encoder);
    if (s.library) FreeLibrary(s.library);
    if (s.texture) cuGraphicsUnregisterResource(s.texture);
    if (s.context) cuCtxDestroy(s.context);
    if (s.file && s.file != INVALID_HANDLE_VALUE && !CloseHandle(s.file))
        fail("Close H.264 file", GetLastError());
    s = {};
}
}

#define EXPORT extern "C" __declspec(dllexport)

EXPORT const char *atlas_error() { return error; }

EXPORT int atlas_open(const wchar_t *path, unsigned texture, int width, int height, int fps, int bitrate) {
    if (s.encoder) return fail("Encoder already open");
    error[0] = 0;
    if (!path || !texture || width < 2 || width > 4096 || height < 2 || height > 4096 ||
        ((width | height) & 1) || fps < 1 || fps > 120 || bitrate <= 0)
        return fail("Invalid encoder settings");
    s.width = width;
    s.height = height;
    if (start(texture, fps, bitrate)) {
        release();
        return -1;
    }
    s.file = CreateFileW(path, GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (s.file == INVALID_HANDLE_VALUE) {
        fail("Create H.264 file", GetLastError());
        release();
        return -1;
    }
    return 0;
}

EXPORT int atlas_frame() {
    if (!s.encoder) return fail("Encoder not open");
    if (error[0]) return -1;
    if (s.pending && submit()) return -1;
    if (s.submitted - s.written == depth && drain()) return -1;
    Slot &slot = s.slots[s.submitted % depth];
    CUDA(cuGraphicsMapResources(1, &s.texture, nullptr));
    CUDA_MEMCPY2D copy = {};
    copy.srcMemoryType = CU_MEMORYTYPE_ARRAY;
    copy.dstMemoryType = CU_MEMORYTYPE_DEVICE;
    copy.dstDevice = slot.pixels;
    copy.dstPitch = slot.pitch;
    copy.WidthInBytes = s.width * 4;
    copy.Height = s.height;
    CUresult result = cuGraphicsSubResourceGetMappedArray(&copy.srcArray, s.texture, 0, 0);
    if (result == CUDA_SUCCESS) result = cuMemcpy2DAsync(&copy, nullptr);
    CUDA(cuGraphicsUnmapResources(1, &s.texture, nullptr));
    if (result != CUDA_SUCCESS) return cudaError("Copy WGL texture to CUDA", result);
    s.pending = true;
    return 0;
}

EXPORT int atlas_close() {
    if (s.encoder) finish();
    release();
    return error[0] ? -1 : 0;
}
