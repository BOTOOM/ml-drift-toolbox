const HF = 'https://huggingface.co'
const LC = `${HF}/litert-community`
const resolve = (repo: string, file: string) => `${repo}/resolve/main/${file}`

export interface ModelFile {
  url: string
  mb: number
}

export interface ModelInfo {
  name: string
  license: string
  page: string
  files: Record<string, ModelFile>
  /** Set when the model is known to fail or misbehave on the WebGPU delegate. */
  wasmOnly?: boolean
}

function model(repo: string, name: string, license: string, files: Record<string, [string, number]>, wasmOnly = false): ModelInfo {
  return {
    name,
    license,
    page: repo,
    wasmOnly,
    files: Object.fromEntries(Object.entries(files).map(([k, [file, mb]]) => [k, { url: resolve(repo, file), mb }])),
  }
}

export const MODELS = {
  yolox: model(`${LC}/yolox-tiny-litert`, 'YOLOX-Tiny', 'Apache-2.0', { net: ['yolox_tiny.tflite', 10.4] }),
  classifier: model(`${LC}/MediaPipe-ImageClassifier-EfficientNet-Lite0`, 'EfficientNet-Lite0', 'Apache-2.0', {
    net: ['efficientnet_lite0_float32.tflite', 18.6],
    labels: ['labels.txt', 0.01],
  }),
  depth: model(`${LC}/depth-anything-v2-small`, 'Depth Anything V2 Small', 'Apache-2.0', {
    net: ['tflite/depth_anything_v2_small_wi8_afp32.tflite', 27.7],
  }),
  selfie: model(`${LC}/MediaPipe-ImageSegmenter-Selfie-Multiclass`, 'Selfie Multiclass', 'Apache-2.0', {
    net: ['selfie_multiclass_256x256.tflite', 16.4],
  }),
  street: model(`${LC}/PIDNet-S-Cityscapes-LiteRT`, 'PIDNet-S Cityscapes', 'MIT', { net: ['pidnet_s.tflite', 30.7] }, true),
  pose: model(`${LC}/RTMPose-s-LiteRT`, 'RTMPose-S', 'Apache-2.0', { net: ['rtmpose_s_fp16.tflite', 11.1] }),
  face: model(`${LC}/YuNet-Face-LiteRT`, 'YuNet', 'BSD-3-Clause', { net: ['yunet_fp16.tflite', 0.3] }),
  plant: model(`${LC}/PlantNet-300K-ResNet18-LiteRT`, 'PlantNet-300K ResNet18', 'Apache-2.0', {
    net: ['plantnet.tflite', 46.9],
    species: ['plantnet300K_species_id_2_name.json', 0.05],
  }),
  ocr: model(`${LC}/PP-OCRv5-LiteRT`, 'PP-OCRv5', 'Apache-2.0', {
    det: ['ppocr_det_fp16.tflite', 10.1],
    rec: ['ppocr_rec_fp32.tflite', 32.9],
    dict: ['ppocrv5_dict.txt', 0.07],
  }, true),
  clipseg: model(`${LC}/CLIPSeg-rd64-LiteRT`, 'CLIPSeg rd64', 'Apache-2.0', {
    vision: ['clipseg_vision_fp16.tflite', 144.8],
    text: ['clipseg_text_fp16.tflite', 76.1],
    decoder: ['clipseg_decoder.tflite', 4.6],
    embeddings: ['token_embedding_f16.bin', 50.6],
    projection: ['text_projection_f16.bin', 0.5],
    vocab: ['vocab.json', 1],
    merges: ['merges.txt', 0.5],
  }),
  yamnet: model(`${LC}/MediaPipe-AudioClassifier-YAMNet`, 'YAMNet', 'Apache-2.0', {
    net: ['yamnet.tflite', 4.1],
    labels: ['yamnet_label_list.txt', 0.01],
  }, true),
  whisperTiny: model(`${LC}/whisper-tiny`, 'Whisper Tiny', 'Apache-2.0', { net: ['whisper_tiny_30s_i8.tflite', 41.1] }, true),
  whisperBase: model(`${LC}/whisper-base`, 'Whisper Base', 'Apache-2.0', { net: ['whisper_base_30s_i8.tflite', 77] }, true),
  whisperVocab: model(`${HF}/openai/whisper-tiny`, 'Whisper vocab', 'Apache-2.0', { vocab: ['vocab.json', 0.8] }),
  vad: model(`${HF}/soniqo/Silero-VAD-v5-LiteRT`, 'Silero VAD v5', 'MIT', { net: ['silero-vad.tflite', 1.3] }, true),
  speaker: model(`${LC}/Speaker-Diarization-LiteRT`, 'WeSpeaker ResNet34', 'CC-BY-4.0', { net: ['wespeaker_emb_fp16.tflite', 13.4] }),
} satisfies Record<string, ModelInfo>

export type ModelId = keyof typeof MODELS

export const totalMb = (id: ModelId) => Object.values(MODELS[id].files).reduce((sum, f) => sum + f.mb, 0)

export interface LlmOption {
  id: string
  label: string
  url: string
  mb: number
  note: string
}

export const LLMS: LlmOption[] = [
  {
    id: 'qwen3',
    label: 'Qwen3 0.6B',
    url: resolve(`${LC}/Qwen3-0.6B`, 'Qwen3-0.6B.litertlm'),
    mb: 614,
    note: 'Rápido y ligero (0.6B): útil para consultas simples; puede fallar en traducciones o reglas estrictas.',
  },
  {
    id: 'gemma4',
    label: 'Gemma 4 E2B',
    url: resolve(`${LC}/gemma-4-E2B-it-litert-lm`, 'gemma-4-E2B-it-web.litertlm'),
    mb: 2008,
    note: 'Mejor seguimiento de instrucciones y traducción (2B); requiere GPU y buena memoria.',
  },
  {
    id: 'smollm',
    label: 'SmolLM2 135M',
    url: resolve(`${LC}/SmolLM2-135M-Instruct`, 'SmolLM2_135M_Instruct.litertlm'),
    mb: 143,
    note: 'Muy ligero (135M): solo para pruebas rápidas; seguimiento limitado en español y traducción.',
  },
]
