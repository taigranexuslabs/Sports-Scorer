import * as Crypto from 'expo-crypto';
import { z } from 'zod';

const EnvelopeSchema = z.object({
  op: z.number(),
  d: z.unknown(),
});

const HelloSchema = z.object({
  rpcVersion: z.number().int().positive(),
  authentication: z.object({
    challenge: z.string(),
    salt: z.string(),
  }).optional(),
});

const RequestResponseSchema = z.object({
  requestId: z.string(),
  requestStatus: z.object({
    result: z.boolean(),
    code: z.number(),
    comment: z.string().optional(),
  }),
  responseData: z.unknown().optional(),
});

const SceneListSchema = z.object({
  scenes: z.array(z.object({
    sceneIndex: z.number(),
    sceneName: z.string(),
  })),
  currentProgramSceneName: z.string().nullable(),
});

const SceneItemsSchema = z.object({
  sceneItems: z.array(z.object({
    sceneItemId: z.number(),
    sourceName: z.string(),
    sceneItemEnabled: z.boolean(),
  })),
});

const StreamStatusSchema = z.object({
  outputActive: z.boolean(),
  outputReconnecting: z.boolean().optional(),
});

const SpecialInputsSchema = z.object({
  desktop1: z.string().nullable().optional(),
  desktop2: z.string().nullable().optional(),
  mic1: z.string().nullable().optional(),
  mic2: z.string().nullable().optional(),
  mic3: z.string().nullable().optional(),
  mic4: z.string().nullable().optional(),
});

const InputMuteSchema = z.object({
  inputMuted: z.boolean(),
});

export type ObsScene = z.infer<typeof SceneListSchema>['scenes'][number];
export type ObsSceneItem = z.infer<typeof SceneItemsSchema>['sceneItems'][number];
export type ObsAudioInput = { inputName: string; inputMuted: boolean };
export type ObsStreamStatus = z.infer<typeof StreamStatusSchema>;

type PendingRequest = {
  requestType: string;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

async function createAuthentication(password: string, salt: string, challenge: string) {
  const secret = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    password + salt,
    { encoding: Crypto.CryptoEncoding.BASE64 },
  );
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    secret + challenge,
    { encoding: Crypto.CryptoEncoding.BASE64 },
  );
}

export function createObsWebSocketUrl(host: string, port: string): string {
  const normalizedHost = host.trim();
  const parsedPort = Number(port);
  if (!normalizedHost) throw new Error('Enter the computer running OBS or PRISM Desktop.');
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    throw new Error('Enter a valid WebSocket port between 1 and 65535.');
  }

  let url: URL;
  try {
    url = new URL(`ws://${normalizedHost}:${parsedPort}`);
  } catch {
    throw new Error('Enter a valid computer IP address or hostname.');
  }
  if (url.protocol !== 'ws:' || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Enter only the computer IP address or hostname.');
  }
  return url.toString();
}

export class ObsRemoteClient {
  private socket: WebSocket | null = null;
  private password = '';
  private identified = false;
  private requestCounter = 0;
  private connectionTimeout: ReturnType<typeof setTimeout> | null = null;
  private connectResolve: (() => void) | null = null;
  private connectReject: ((error: Error) => void) | null = null;
  private readonly pendingRequests = new Map<string, PendingRequest>();

  constructor(private readonly onDisconnected: (message: string) => void) {}

  connect(url: string, password: string): Promise<void> {
    if (this.socket) throw new Error('Disconnect the current encoder before connecting again.');

    return new Promise((resolve, reject) => {
      this.password = password;
      this.connectResolve = resolve;
      this.connectReject = reject;
      this.connectionTimeout = setTimeout(() => {
        this.failConnection(new Error('OBS WebSocket timed out. Check its address, port, and settings.'));
      }, 10000);

      try {
        const socket = new WebSocket(url);
        this.socket = socket;
        socket.onmessage = (event) => {
          if (this.socket === socket) this.handleMessage(socket, event.data);
        };
        socket.onerror = () => {
          if (this.identified) {
            this.disconnect();
            this.onDisconnected('Encoder connection was lost.');
          } else {
            this.failConnection(new Error('Could not connect to OBS WebSocket. Check its address and firewall.'));
          }
        };
        socket.onclose = (event) => this.handleClose(socket, event.reason);
      } catch (error) {
        this.failConnection(
          error instanceof Error ? error : new Error('Could not open the OBS WebSocket connection.'),
        );
      }
    });
  }

  disconnect(): void {
    const socket = this.socket;
    this.socket = null;
    this.identified = false;
    this.password = '';
    this.clearConnectionTimer();
    this.rejectPendingRequests(new Error('Encoder connection closed.'));
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000);
  }

  async getSceneList() {
    return SceneListSchema.parse(await this.request('GetSceneList'));
  }

  async getSceneItems(sceneName: string): Promise<ObsSceneItem[]> {
    const result = SceneItemsSchema.parse(await this.request('GetSceneItemList', { sceneName }));
    return result.sceneItems;
  }

  async setCurrentScene(sceneName: string): Promise<void> {
    await this.request('SetCurrentProgramScene', { sceneName });
  }

  async setSceneItemEnabled(
    sceneName: string,
    sceneItemId: number,
    sceneItemEnabled: boolean,
  ): Promise<void> {
    await this.request('SetSceneItemEnabled', { sceneName, sceneItemId, sceneItemEnabled });
  }

  async getStreamStatus(): Promise<ObsStreamStatus> {
    return StreamStatusSchema.parse(await this.request('GetStreamStatus'));
  }

  async startStream(): Promise<void> {
    await this.request('StartStream');
  }

  async stopStream(): Promise<void> {
    await this.request('StopStream');
  }

  async getAudioInputs(): Promise<ObsAudioInput[]> {
    const specialInputs = SpecialInputsSchema.parse(await this.request('GetSpecialInputs'));
    const inputNames = Array.from(new Set([
      specialInputs.desktop1,
      specialInputs.desktop2,
      specialInputs.mic1,
      specialInputs.mic2,
      specialInputs.mic3,
      specialInputs.mic4,
    ].filter((inputName): inputName is string => Boolean(inputName))));

    return Promise.all(inputNames.map(async (inputName) => {
      const state = InputMuteSchema.parse(await this.request('GetInputMute', { inputName }));
      return { inputName, inputMuted: state.inputMuted };
    }));
  }

  async setInputMuted(inputName: string, inputMuted: boolean): Promise<void> {
    await this.request('SetInputMute', { inputName, inputMuted });
  }

  private async request(requestType: string, requestData?: Record<string, unknown>): Promise<unknown> {
    const socket = this.socket;
    if (!socket || !this.identified || socket.readyState !== WebSocket.OPEN) {
      throw new Error('Encoder is disconnected.');
    }

    const requestId = `sportsscorer-${Date.now()}-${++this.requestCounter}`;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error(`${requestType} timed out. Try refreshing the encoder controls.`));
      }, 8000);
      this.pendingRequests.set(requestId, { requestType, resolve, reject, timeout });

      try {
        socket.send(JSON.stringify({
          op: 6,
          d: {
            requestType,
            requestId,
            ...(requestData ? { requestData } : {}),
          },
        }));
      } catch (error) {
        clearTimeout(timeout);
        this.pendingRequests.delete(requestId);
        reject(error instanceof Error ? error : new Error(`Could not send ${requestType}.`));
      }
    });
  }

  private handleMessage(socket: WebSocket, rawData: unknown): void {
    if (typeof rawData !== 'string') {
      this.failConnection(new Error('OBS WebSocket sent an unsupported message.'));
      return;
    }

    let envelope: z.infer<typeof EnvelopeSchema>;
    try {
      envelope = EnvelopeSchema.parse(JSON.parse(rawData));
    } catch {
      this.failConnection(new Error('OBS WebSocket sent an invalid message.'));
      return;
    }
    if (!isRecord(envelope.d)) {
      this.failConnection(new Error('OBS WebSocket sent an invalid message body.'));
      return;
    }

    if (envelope.op === 0) {
      void this.identify(socket, envelope.d);
      return;
    }
    if (envelope.op === 2) {
      this.identified = true;
      this.password = '';
      this.clearConnectionTimer();
      const resolve = this.connectResolve;
      this.connectResolve = null;
      this.connectReject = null;
      resolve?.();
      return;
    }
    if (envelope.op !== 7) return;

    const responseResult = RequestResponseSchema.safeParse(envelope.d);
    if (!responseResult.success) {
      this.failConnection(new Error('OBS WebSocket sent an invalid request response.'));
      return;
    }
    const response = responseResult.data;
    const pending = this.pendingRequests.get(response.requestId);
    if (!pending) return;

    clearTimeout(pending.timeout);
    this.pendingRequests.delete(response.requestId);
    if (!response.requestStatus.result) {
      pending.reject(new Error(
        response.requestStatus.comment ||
        `OBS rejected ${pending.requestType} (code ${response.requestStatus.code}).`,
      ));
      return;
    }
    pending.resolve(response.responseData ?? {});
  }

  private async identify(socket: WebSocket, rawHello: Record<string, unknown>): Promise<void> {
    const hello = HelloSchema.safeParse(rawHello);
    if (!hello.success) {
      this.failConnection(new Error('OBS WebSocket sent an unsupported handshake.'));
      return;
    }

    try {
      const authentication = hello.data.authentication
        ? await createAuthentication(
          this.password,
          hello.data.authentication.salt,
          hello.data.authentication.challenge,
        )
        : undefined;
      if (this.socket !== socket || socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify({
        op: 1,
        d: {
          rpcVersion: hello.data.rpcVersion,
          eventSubscriptions: 0,
          ...(authentication ? { authentication } : {}),
        },
      }));
    } catch {
      this.failConnection(new Error('Could not authenticate with OBS WebSocket.'));
    }
  }

  private handleClose(socket: WebSocket, reason: string): void {
    if (this.socket !== socket) return;
    const wasIdentified = this.identified;
    this.socket = null;
    this.identified = false;
    this.password = '';
    this.clearConnectionTimer();
    this.rejectPendingRequests(new Error('Encoder connection closed.'));

    if (this.connectReject) {
      const reject = this.connectReject;
      this.connectResolve = null;
      this.connectReject = null;
      reject(new Error(reason || 'OBS WebSocket closed before connecting. Check its password.'));
      return;
    }
    if (wasIdentified) this.onDisconnected(reason || 'Encoder disconnected.');
  }

  private failConnection(error: Error): void {
    this.clearConnectionTimer();
    const reject = this.connectReject;
    this.connectResolve = null;
    this.connectReject = null;
    reject?.(error);
    this.disconnect();
  }

  private clearConnectionTimer(): void {
    if (this.connectionTimeout) clearTimeout(this.connectionTimeout);
    this.connectionTimeout = null;
  }

  private rejectPendingRequests(error: Error): void {
    for (const pending of this.pendingRequests.values()) {
      clearTimeout(pending.timeout);
      pending.reject(error);
    }
    this.pendingRequests.clear();
  }
}
