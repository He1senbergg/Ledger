// Windows x64. Call all exports on the thread that owns the current WGL context.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <GL/gl.h>
#include <cuda.h>
#include <cudaGL.h>
#include <nvEncodeAPI.h>
#include <stdio.h>

namespace {
constexpr unsigned depth = 10;
enum Codec { H264, HEVC, AV1 };
const GUID codecs[] = {NV_ENC_CODEC_H264_GUID, NV_ENC_CODEC_HEVC_GUID, NV_ENC_CODEC_AV1_GUID};
const GUID profiles[] = {NV_ENC_H264_PROFILE_HIGH_GUID, NV_ENC_HEVC_PROFILE_MAIN_GUID, NV_ENC_AV1_PROFILE_MAIN_GUID};
const GUID presets[] = {
    NV_ENC_PRESET_P1_GUID, NV_ENC_PRESET_P2_GUID, NV_ENC_PRESET_P3_GUID, NV_ENC_PRESET_P4_GUID,
    NV_ENC_PRESET_P5_GUID, NV_ENC_PRESET_P6_GUID, NV_ENC_PRESET_P7_GUID
};
// Little-endian RGBA bytes form an ABGR word.
constexpr auto format = NV_ENC_BUFFER_FORMAT_ABGR;

struct Slot {
    CUevent copied;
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
    bool framed;
    unsigned width, height;
    unsigned capacity;
    Slot slots[depth];
    uint64_t submitted, written;
    uint64_t queued;
    CUstream stream;
    HANDLE space, ready, stop, worker;
    char workerError[512];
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

void setColor(NV_ENC_CONFIG_H264_VUI_PARAMETERS &vui) {
    vui.videoSignalTypePresentFlag = 1;
    vui.videoFullRangeFlag = 0;
    vui.colourDescriptionPresentFlag = 1;
    vui.colourPrimaries = NV_ENC_VUI_COLOR_PRIMARIES_BT709;
    vui.transferCharacteristics = NV_ENC_VUI_TRANSFER_CHARACTERISTIC_SRGB;
    vui.colourMatrix = NV_ENC_VUI_MATRIX_COEFFS_BT709;
}

int start(unsigned texture, unsigned fps, unsigned bitrate, Codec codec, int speed) {
    CUDA(cuInit(0));
    CUdevice device;
    unsigned count = 0;
    CUDA(cuGLGetDevices(&count, &device, 1, CU_GL_DEVICE_LIST_CURRENT_FRAME));
    if (!count) return fail("No CUDA device for the current WGL context");
    CUDA(cuCtxCreate(&s.context, CU_CTX_SCHED_AUTO, device));
    CUDA(cuGraphicsGLRegisterImage(&s.texture, texture, GL_TEXTURE_2D, CU_GRAPHICS_REGISTER_FLAGS_READ_ONLY));

    CUDA(cuStreamCreate(&s.stream, CU_STREAM_NON_BLOCKING));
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
    init.encodeGUID = codecs[codec];
    init.presetGUID = presets[speed - 1];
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
    config.profileGUID = profiles[codec];
    config.gopLength = 120;
    config.frameIntervalP = 1;
    auto &rc = config.rcParams;
    rc.rateControlMode = NV_ENC_PARAMS_RC_VBR;
    rc.averageBitRate = bitrate;
    rc.maxBitRate = bitrate * 2;
    rc.enableLookahead = 0;
    rc.lookaheadDepth = 0;
    rc.enableAQ = 1;
    if (codec == H264) {
        auto &avc = config.encodeCodecConfig.h264Config;
        avc.level = NV_ENC_LEVEL_AUTOSELECT;
        avc.idrPeriod = config.gopLength;
        avc.repeatSPSPPS = 1;
        avc.outputAUD = 1;
        setColor(avc.h264VUIParameters);
    } else if (codec == HEVC) {
        auto &hevc = config.encodeCodecConfig.hevcConfig;
        hevc.level = NV_ENC_LEVEL_AUTOSELECT;
        hevc.tier = rc.maxBitRate > 60000000 ? NV_ENC_TIER_HEVC_HIGH : NV_ENC_TIER_HEVC_MAIN;
        hevc.idrPeriod = config.gopLength;
        hevc.repeatSPSPPS = 1;
        hevc.outputAUD = 1;
        setColor(hevc.hevcVUIParameters);
    } else {
        auto &av1 = config.encodeCodecConfig.av1Config;
        av1.level = NV_ENC_LEVEL_AV1_AUTOSELECT;
        av1.tier = rc.maxBitRate > 60000000 ? NV_ENC_TIER_AV1_1 : NV_ENC_TIER_AV1_0;
        av1.idrPeriod = config.gopLength;
        av1.repeatSeqHdr = 1;
        av1.outputAnnexBFormat = 0;
        av1.colorPrimaries = NV_ENC_VUI_COLOR_PRIMARIES_BT709;
        av1.transferCharacteristics = NV_ENC_VUI_TRANSFER_CHARACTERISTIC_SRGB;
        av1.matrixCoefficients = NV_ENC_VUI_MATRIX_COEFFS_BT709;
        av1.colorRange = 0;
    }
    init.encodeConfig = &config;
    NV(nvEncInitializeEncoder(s.encoder, &init));

    // Independent AV1 workers each own a ring and only need two spare slots.
    s.capacity = codec == AV1 && speed == 1 ? 5 : depth;
    for (unsigned i = 0; i < s.capacity; ++i) {
        Slot &slot = s.slots[i];
        CUDA(cuEventCreate(&slot.copied, CU_EVENT_DISABLE_TIMING | CU_EVENT_BLOCKING_SYNC));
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

int drain(Session &s) {
    Slot &slot = s.slots[s.written % s.capacity];
    NV_ENC_LOCK_BITSTREAM lock = {};
    lock.version = NV_ENC_LOCK_BITSTREAM_VER;
    lock.outputBitstream = slot.output;
    NV(nvEncLockBitstream(s.encoder, &lock));
    DWORD size = lock.bitstreamSizeInBytes, bytes = 0;
    if (!size) fail("Empty NVENC packet");
    if (s.framed && !error[0]) {
        const uint32_t header[] = {size, lock.pictureType == NV_ENC_PIC_TYPE_IDR ? 1u : 0u};
        if (!WriteFile(s.file, header, sizeof(header), &bytes, nullptr) || bytes != sizeof(header))
            fail("Write video packet header", GetLastError());
    }
    if (!error[0] && (!WriteFile(s.file, lock.bitstreamBufferPtr, size, &bytes, nullptr) || bytes != size))
        fail("Write video bitstream", GetLastError());
    NV(nvEncUnlockBitstream(s.encoder, slot.output));
    NV(nvEncUnmapInputResource(s.encoder, slot.mapped));
    slot.mapped = nullptr;
    ++s.written;
    return error[0] ? -1 : 0;
}

int submit(Session &s) {
    Slot &slot = s.slots[s.submitted % s.capacity];
    CUDA(cuEventSynchronize(slot.copied));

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
    return 0;
}

int finish(Session &s) {
    NV_ENC_PIC_PARAMS eos = {};
    eos.version = NV_ENC_PIC_PARAMS_VER;
    eos.encodePicFlags = NV_ENC_PIC_FLAG_EOS;
    NV(nvEncEncodePicture(s.encoder, &eos));
    // A failed lock or unmap cannot safely be retried on the same slot.
    if (error[0]) return -1;
    while (s.written < s.submitted) if (drain(s)) return -1;
    return 0;
}

// WaitForMultipleObjects prefers ready over stop, so close drains all queued frames.
int pump(Session &s) {
    HANDLE handles[] = {s.ready, s.stop};
    for (;;) {
        DWORD result = WaitForMultipleObjects(2, handles, FALSE, INFINITE);
        if (result == WAIT_OBJECT_0 + 1) return 0;
        if (result != WAIT_OBJECT_0) return fail("Wait for input", GetLastError());
        if (submit(s)) return -1;
        if (s.submitted - s.written >= 3) {
            if (drain(s)) return -1;
            if (!ReleaseSemaphore(s.space, 1, nullptr)) return fail("Return encoder slot", GetLastError());
        }
    }
}

DWORD WINAPI encode(void *data) {
    Session &s = *static_cast<Session *>(data);
    CUresult result = cuCtxPushCurrent(s.context);
    if (result == CUDA_SUCCESS) {
        pump(s);
        finish(s);
        CUcontext context;
        result = cuCtxPopCurrent(&context);
    }
    if (result != CUDA_SUCCESS) cudaError("Encoder CUDA context", result);
    if (error[0]) memcpy(s.workerError, error, sizeof(error));
    return error[0] ? 1 : 0;
}

void release() {
    if (s.worker) CloseHandle(s.worker);
    if (s.ready) CloseHandle(s.ready);
    if (s.space) CloseHandle(s.space);
    if (s.stop) CloseHandle(s.stop);
    if (s.stream) cuStreamSynchronize(s.stream);
    for (Slot &slot : s.slots) {
        if (slot.mapped) s.api.nvEncUnmapInputResource(s.encoder, slot.mapped);
        if (slot.output) s.api.nvEncDestroyBitstreamBuffer(s.encoder, slot.output);
        if (slot.registration) s.api.nvEncUnregisterResource(s.encoder, slot.registration);
        if (slot.copied) cuEventDestroy(slot.copied);
        if (slot.pixels) cuMemFree(slot.pixels);
    }
    if (s.encoder) s.api.nvEncDestroyEncoder(s.encoder);
    if (s.library) FreeLibrary(s.library);
    if (s.texture) cuGraphicsUnregisterResource(s.texture);
    if (s.stream) cuStreamDestroy(s.stream);
    if (s.context) cuCtxDestroy(s.context);
    if (s.file && s.file != INVALID_HANDLE_VALUE && !CloseHandle(s.file))
        fail("Close video stream", GetLastError());
    s = {};
}
}

#define EXPORT extern "C" __declspec(dllexport)

EXPORT const char *atlas_error() { return error; }

static int openSession(const wchar_t *path, HANDLE stream, unsigned texture, int width, int height,
                       int fps, int bitrate, int codec, int preset) {
    if (s.encoder) return fail("Encoder already open");
    error[0] = 0;
    if ((!path && !stream) || !texture || width < 2 || width > 4096 || height < 2 || height > 4096 ||
        ((width | height) & 1) || fps < 1 || fps > 120 || bitrate <= 0 ||
        codec < H264 || codec > AV1 || preset < 1 || preset > 7 || stream == INVALID_HANDLE_VALUE)
        return fail("Invalid encoder settings");
    s.width = width;
    s.height = height;
    if (start(texture, fps, bitrate, static_cast<Codec>(codec), preset)) {
        release();
        return -1;
    }
    if (stream) {
        s.framed = true;
        if (!DuplicateHandle(GetCurrentProcess(), stream, GetCurrentProcess(), &s.file,
                             0, FALSE, DUPLICATE_SAME_ACCESS)) {
            fail("Duplicate video pipe", GetLastError());
            release();
            return -1;
        }
    } else {
        s.file = CreateFileW(path, GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
    }
    if (s.file == INVALID_HANDLE_VALUE) {
        fail("Create H.264 file", GetLastError());
        release();
        return -1;
    }
    s.ready = CreateSemaphoreW(nullptr, 0, s.capacity, nullptr);
    if (s.ready) s.space = CreateSemaphoreW(nullptr, s.capacity, s.capacity, nullptr);
    if (s.space) s.stop = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    if (s.stop) s.worker = CreateThread(nullptr, 0, encode, &s, 0, nullptr);
    if (!s.worker) {
        fail("Start encoder thread", GetLastError());
        release();
        return -1;
    }
    return 0;
}

EXPORT int atlas_open(const wchar_t *path, unsigned texture, int width, int height, int fps, int bitrate) {
    return openSession(path, nullptr, texture, width, height, fps, bitrate, H264, 5);
}

EXPORT int atlas_open_pipe(HANDLE pipe, unsigned texture, int width, int height,
                           int fps, int bitrate, int codec, int preset) {
    return openSession(nullptr, pipe, texture, width, height, fps, bitrate, codec, preset);
}

// The CLI owns one export per process. The second WGL thread borrows the
// session while holding a shared lock, registering only its own GL texture.
static SRWLOCK lifetime = SRWLOCK_INIT;
static Session *shared;
thread_local CUgraphicsResource peerTexture;
thread_local bool attached;

EXPORT int atlas_share() {
    size_t available = 0, total = 0;
    if (!s.encoder || cuMemGetInfo(&available, &total) != CUDA_SUCCESS ||
        available < 2ull * 1024 * 1024 * 1024) return 0;
    AcquireSRWLockExclusive(&lifetime);
    shared = &s;
    ReleaseSRWLockExclusive(&lifetime);
    return 1;
}

EXPORT int atlas_attach(unsigned texture) {
    error[0] = 0;
    if (attached || !texture) return fail("Invalid peer texture");
    AcquireSRWLockShared(&lifetime);
    if (!shared) {
        ReleaseSRWLockShared(&lifetime);
        return fail("No active export");
    }
    CUresult result = cuCtxPushCurrent(shared->context);
    if (result == CUDA_SUCCESS) {
        result = cuGraphicsGLRegisterImage(&peerTexture, texture, GL_TEXTURE_2D,
                                           CU_GRAPHICS_REGISTER_FLAGS_READ_ONLY);
        if (result == CUDA_SUCCESS) {
            attached = true;
            return 0;
        }
        CUcontext context;
        cuCtxPopCurrent(&context);
    }
    ReleaseSRWLockShared(&lifetime);
    return cudaError("Register peer texture", result);
}

EXPORT int atlas_detach() {
    if (!attached) return 0;
    CUresult sync = cuStreamSynchronize(shared->stream);
    CUresult detach = cuGraphicsUnregisterResource(peerTexture);
    CUcontext context;
    CUresult pop = cuCtxPopCurrent(&context);
    peerTexture = nullptr;
    attached = false;
    ReleaseSRWLockShared(&lifetime);
    if (sync != CUDA_SUCCESS) return cudaError("Finish peer copy", sync);
    if (detach != CUDA_SUCCESS) return cudaError("Release peer texture", detach);
    return pop == CUDA_SUCCESS ? 0 : cudaError("Release peer context", pop);
}

static int enqueue(Session &s, CUgraphicsResource texture) {
    if (!s.encoder) return fail("Encoder not open");
    if (error[0]) return -1;
    HANDLE handles[] = {s.worker, s.space};
    DWORD resultWait = WaitForMultipleObjects(2, handles, FALSE, INFINITE);
    if (resultWait == WAIT_OBJECT_0) return fail("Encoder thread stopped", 0, s.workerError);
    if (resultWait != WAIT_OBJECT_0 + 1) return fail("Wait for free encoder slot", GetLastError());
    Slot &slot = s.slots[s.queued % s.capacity];
    // Map and unmap order the CUDA copy between WGL draws to this shared texture.
    CUDA(cuGraphicsMapResources(1, &texture, s.stream));
    CUDA_MEMCPY2D copy = {};
    copy.srcMemoryType = CU_MEMORYTYPE_ARRAY;
    copy.dstMemoryType = CU_MEMORYTYPE_DEVICE;
    copy.dstDevice = slot.pixels;
    copy.dstPitch = slot.pitch;
    copy.WidthInBytes = s.width * 4;
    copy.Height = s.height;
    CUresult result = cuGraphicsSubResourceGetMappedArray(&copy.srcArray, texture, 0, 0);
    if (result == CUDA_SUCCESS) result = cuMemcpy2DAsync(&copy, s.stream);
    CUDA(cuGraphicsUnmapResources(1, &texture, s.stream));
    if (result != CUDA_SUCCESS) return cudaError("Copy WGL texture to CUDA", result);
    CUDA(cuEventRecord(slot.copied, s.stream));
    ++s.queued;
    if (!ReleaseSemaphore(s.ready, 1, nullptr)) return fail("Publish encoder slot", GetLastError());
    return 0;
}


// The JS frame counter hands off exclusive access to enqueue in display order.
EXPORT int atlas_frame() {
    return attached ? enqueue(*shared, peerTexture) : enqueue(s, s.texture);
}

EXPORT int atlas_close() {
    AcquireSRWLockExclusive(&lifetime);
    if (shared == &s) shared = nullptr;
    ReleaseSRWLockExclusive(&lifetime);
    if (s.worker) {
        if (!SetEvent(s.stop) || WaitForSingleObject(s.worker, INFINITE) != WAIT_OBJECT_0)
            return fail("Join encoder thread", GetLastError());
        if (s.workerError[0]) fail("Encoder thread", 0, s.workerError);
        if (s.queued != s.written) fail("Missing encoder output");
    }
    release();
    return error[0] ? -1 : 0;
}
