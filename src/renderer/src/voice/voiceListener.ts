import { Model, type KaldiRecognizer } from "vosk-browser";
import { parseHeatCommand } from "../core/commandParser";

const modelUrl = "voice-model://model/vosk-model-small-en-us-0.15.tar.gz";
const cooldownMs = 1000;
const grammar = JSON.stringify([
  "[unk]",
  "heat",
  "zero",
  "oh",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
  "hundred",
]);

const workletSource = `
class HeatCommandCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Float32Array(4096);
    this.offset = 0;
  }

  process(inputs, outputs) {
    for (const channel of outputs[0] ?? []) channel.fill(0);
    const input = inputs[0]?.[0];
    if (input) {
      for (const sample of input) {
        this.samples[this.offset++] = sample;
        if (this.offset === this.samples.length) {
          const chunk = this.samples;
          this.samples = new Float32Array(4096);
          this.offset = 0;
          this.port.postMessage(chunk, [chunk.buffer]);
        }
      }
    }
    return true;
  }
}

registerProcessor("heat-command-capture", HeatCommandCapture);
`;

function loadModel(): Promise<Model> {
  const model = new Model(modelUrl);
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      model.terminate();
      reject(new Error("Timed out loading the offline speech model."));
    }, 60_000);
    const fail = (error: Error) => {
      window.clearTimeout(timer);
      model.terminate();
      reject(error);
    };

    model.on("load", (message) => {
      if (!("result" in message) || typeof message.result !== "boolean") return;
      window.clearTimeout(timer);
      if (message.result) resolve(model);
      else fail(new Error("Unable to load the offline speech model."));
    });
    model.on("error", (message) => {
      if ("error" in message) fail(new Error(message.error));
    });
  });
}

export type VoiceListenerCallbacks = {
  onHeatCommand: (number: number) => void;
  onUnintelligible: () => void;
  onError: (error: unknown) => void;
};

export class VoiceListener {
  private disposed = false;
  private stream: MediaStream | null = null;
  private model: Model | null = null;
  private recognizer: KaldiRecognizer | null = null;
  private audioContext: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private captureNode: AudioWorkletNode | null = null;
  private lastCommandAt = 0;
  private readonly callbacks: VoiceListenerCallbacks;

  constructor(callbacks: VoiceListenerCallbacks) {
    this.callbacks = callbacks;
  }

  async start(): Promise<void> {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone access is not available.");
      }
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
      if (this.disposed) return this.stop();

      try {
        this.model = await loadModel();
      } catch (error) {
        throw new Error("Unable to load the offline speech model.", {
          cause: error,
        });
      }
      if (this.disposed) return this.stop();

      this.recognizer = new this.model.KaldiRecognizer(16_000, grammar);
      this.recognizer.on("result", (message) => {
        if ("error" in message) {
          this.callbacks.onError(new Error(message.error));
          this.stop();
          return;
        }
        if (!("result" in message)) {
          return;
        }
        if (!("text" in message.result)) return;
        const text = message.result.text.trim();
        if (!text) return;
        const number = parseHeatCommand(text);
        if (number === null) {
          this.callbacks.onUnintelligible();
          return;
        }
        const now = Date.now();
        if (now - this.lastCommandAt < cooldownMs) return;
        this.lastCommandAt = now;
        this.callbacks.onHeatCommand(number);
      });
      this.recognizer.on("error", (message) => {
        if (!("error" in message)) return;
        this.callbacks.onError(new Error(message.error));
        this.stop();
      });

      this.audioContext = new AudioContext({ sampleRate: 16_000 });
      const workletUrl = URL.createObjectURL(
        new Blob([workletSource], { type: "text/javascript" }),
      );
      try {
        await this.audioContext.audioWorklet.addModule(workletUrl);
      } finally {
        URL.revokeObjectURL(workletUrl);
      }
      if (this.disposed) return this.stop();

      this.source = this.audioContext.createMediaStreamSource(this.stream);
      this.captureNode = new AudioWorkletNode(
        this.audioContext,
        "heat-command-capture",
        { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] },
      );
      this.captureNode.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (!this.recognizer || this.disposed) return;
        try {
          this.recognizer.acceptWaveformFloat(
            data,
            this.audioContext?.sampleRate ?? 16_000,
          );
        } catch (error) {
          this.callbacks.onError(error);
          this.stop();
        }
      };
      this.source.connect(this.captureNode);
      this.captureNode.connect(this.audioContext.destination);
      if (this.audioContext.state === "suspended")
        await this.audioContext.resume();
    } catch (error) {
      if (this.disposed) return;
      this.stop();
      this.callbacks.onError(error);
    }
  }

  stop(): void {
    this.disposed = true;
    this.captureNode?.port.close();
    this.captureNode?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.recognizer?.remove();
    this.model?.terminate();
    if (this.audioContext && this.audioContext.state !== "closed") {
      void this.audioContext.close().catch((error: unknown) => {
        console.error("Unable to close voice listener audio context", error);
      });
    }
    this.captureNode = null;
    this.source = null;
    this.stream = null;
    this.recognizer = null;
    this.model = null;
    this.audioContext = null;
  }
}
