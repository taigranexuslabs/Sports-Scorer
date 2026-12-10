import AsyncStorage from '@react-native-async-storage/async-storage';
import { Camera, Play, Radio, RefreshCw, Square } from 'lucide-react-native';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import {
  createObsWebSocketUrl,
  ObsAudioInput,
  ObsRemoteClient,
  ObsScene,
  ObsSceneItem,
} from '../services/obsRemote';

const SETTINGS_STORAGE_KEY = 'sports-scorer-encoder-remote-settings-v1';
const DEFAULT_WEBSOCKET_PORT = '4455';

function getDefaultHost(): string {
  try {
    return new URL(process.env.EXPO_PUBLIC_BACKEND_URL || 'http://localhost:4310').hostname;
  } catch {
    return 'localhost';
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The encoder request failed.';
}

export function ObsRemoteControlPanel() {
  const clientRef = useRef<ObsRemoteClient | null>(null);
  const refreshingRef = useRef(false);
  const busyActionRef = useRef(false);
  const [host, setHost] = useState(getDefaultHost);
  const [port, setPort] = useState(DEFAULT_WEBSOCKET_PORT);
  const [password, setPassword] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');
  const [scenes, setScenes] = useState<ObsScene[]>([]);
  const [activeScene, setActiveScene] = useState('');
  const [sceneItems, setSceneItems] = useState<ObsSceneItem[]>([]);
  const [audioInputs, setAudioInputs] = useState<ObsAudioInput[]>([]);
  const [streamActive, setStreamActive] = useState(false);
  const [streamReconnecting, setStreamReconnecting] = useState(false);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(SETTINGS_STORAGE_KEY)
      .then((stored) => {
        if (!active || !stored) return;
        const parsed: unknown = JSON.parse(stored);
        if (
          parsed &&
          typeof parsed === 'object' &&
          'host' in parsed &&
          typeof parsed.host === 'string' &&
          'port' in parsed &&
          typeof parsed.port === 'string'
        ) {
          setHost(parsed.host);
          setPort(parsed.port);
        }
      })
      .catch((storageError: unknown) => {
        if (active) setError(`Could not restore encoder settings: ${getErrorMessage(storageError)}`);
      });

    return () => {
      active = false;
      clientRef.current?.disconnect();
      clientRef.current = null;
    };
  }, []);

  const refreshControls = async (client: ObsRemoteClient) => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    try {
      const [sceneList, streamStatus, inputs] = await Promise.all([
        client.getSceneList(),
        client.getStreamStatus(),
        client.getAudioInputs(),
      ]);
      const currentScene = sceneList.currentProgramSceneName;
      const currentItems = currentScene ? await client.getSceneItems(currentScene) : [];
      setScenes(sceneList.scenes);
      setActiveScene(currentScene ?? '');
      setSceneItems(currentItems);
      setAudioInputs(inputs);
      setStreamActive(streamStatus.outputActive);
      setStreamReconnecting(Boolean(streamStatus.outputReconnecting));
      setError('');
    } finally {
      refreshingRef.current = false;
    }
  };

  useEffect(() => {
    if (!connected) return undefined;
    const timer = setInterval(() => {
      const client = clientRef.current;
      if (!client || busyActionRef.current) return;
      void refreshControls(client).catch((refreshError: unknown) => {
        setError(getErrorMessage(refreshError));
      });
    }, 5000);
    return () => clearInterval(timer);
  }, [connected]);

  const connect = async () => {
    if (clientRef.current) return;
    let url: string;
    try {
      url = createObsWebSocketUrl(host, port);
    } catch (validationError) {
      setError(getErrorMessage(validationError));
      return;
    }

    setConnecting(true);
    setError('');
    const client = new ObsRemoteClient((message) => {
      if (clientRef.current === client) {
        clientRef.current = null;
        setConnected(false);
        setScenes([]);
        setSceneItems([]);
        setAudioInputs([]);
        setError(message);
      }
    });
    clientRef.current = client;

    try {
      await client.connect(url, password);
      if (clientRef.current !== client) throw new Error('Encoder disconnected during connection.');
      setConnected(true);
      setPassword('');
      const warnings: string[] = [];
      try {
        await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({
          host: host.trim(),
          port: String(Number(port)),
        }));
      } catch (storageError) {
        warnings.push(`Connected, but could not save the encoder address: ${getErrorMessage(storageError)}`);
      }
      try {
        await refreshControls(client);
      } catch (refreshError) {
        warnings.push(getErrorMessage(refreshError));
      }
      if (warnings.length) setError(warnings.join(' '));
    } catch (connectionError) {
      client.disconnect();
      clientRef.current = null;
      setConnected(false);
      setError(getErrorMessage(connectionError));
    } finally {
      setConnecting(false);
    }
  };

  const disconnect = () => {
    clientRef.current?.disconnect();
    clientRef.current = null;
    setConnected(false);
    setScenes([]);
    setActiveScene('');
    setSceneItems([]);
    setAudioInputs([]);
    setStreamActive(false);
    setStreamReconnecting(false);
    setError('');
  };

  const runAction = async (label: string, action: (client: ObsRemoteClient) => Promise<void>) => {
    const client = clientRef.current;
    if (!client || busyActionRef.current) return;
    busyActionRef.current = true;
    setBusyAction(label);
    setError('');
    try {
      await action(client);
      await refreshControls(client);
    } catch (actionError) {
      setError(getErrorMessage(actionError));
    } finally {
      busyActionRef.current = false;
      setBusyAction('');
    }
  };

  const changeScene = (sceneName: string) => {
    void runAction(`scene:${sceneName}`, async (client) => {
      await client.setCurrentScene(sceneName);
    });
  };

  const toggleSource = (item: ObsSceneItem, enabled: boolean) => {
    void runAction(`source:${item.sceneItemId}`, async (client) => {
      await client.setSceneItemEnabled(activeScene, item.sceneItemId, enabled);
    });
  };

  const toggleAudio = (input: ObsAudioInput, muted: boolean) => {
    void runAction(`audio:${input.inputName}`, async (client) => {
      await client.setInputMuted(input.inputName, muted);
    });
  };

  const startStream = () => {
    Alert.alert(
      'Start streaming?',
      'This will go live to the destination configured in OBS or PRISM Desktop.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Go live', onPress: () => {
          void runAction('stream', (client) => client.startStream());
        } },
      ],
    );
  };

  const confirmStopStream = () => {
    Alert.alert(
      'Stop the live stream?',
      'This will end the broadcast from OBS or PRISM Desktop.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Stop stream', style: 'destructive', onPress: () => {
          void runAction('stream', (client) => client.stopStream());
        } },
      ],
    );
  };

  const isBusy = Boolean(busyAction);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerIcon}><Radio size={18} color="#0867E8" /></View>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>OBS / PRISM Desktop remote</Text>
          <Text style={styles.subtitle}>
            {connected ? 'Connected over your local network' : 'Control scenes, sources and streaming'}
          </Text>
        </View>
        <View style={[styles.statusDot, connected && styles.statusDotConnected]} />
      </View>

      {!connected ? (
        <>
          <Text style={styles.helpText}>
            Enable the OBS WebSocket server in OBS or PRISM Desktop. Use the computer IP, not
            localhost, when connecting from your phone. The WebSocket password is kept in memory
            and is not saved.
          </Text>
          <View style={styles.connectionFields}>
            <View style={styles.hostField}>
              <Text style={styles.label}>Computer IP / host</Text>
              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                editable={!connecting}
                onChangeText={setHost}
                placeholder="192.168.1.20"
                placeholderTextColor="#94A3B8"
                style={styles.input}
                value={host}
              />
            </View>
            <View style={styles.portField}>
              <Text style={styles.label}>Port</Text>
              <TextInput
                editable={!connecting}
                keyboardType="number-pad"
                onChangeText={setPort}
                style={styles.input}
                value={port}
              />
            </View>
          </View>
          <Text style={styles.label}>WebSocket password</Text>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            editable={!connecting}
            onChangeText={setPassword}
            placeholder="Set in OBS WebSocket Server Settings"
            placeholderTextColor="#94A3B8"
            secureTextEntry
            style={styles.input}
            value={password}
          />
          <Pressable
            accessibilityRole="button"
            disabled={connecting}
            onPress={() => void connect()}
            style={[styles.primaryButton, connecting && styles.buttonDisabled]}
          >
            <Text style={styles.primaryButtonText}>
              {connecting ? 'Connecting…' : 'Connect encoder'}
            </Text>
          </Pressable>
        </>
      ) : (
        <>
          <View style={styles.connectedHeader}>
            <Text style={styles.connectedLabel}>Connected to {host}:{port}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={isBusy}
              onPress={disconnect}
              style={styles.disconnectButton}
            >
              <Text style={styles.disconnectText}>Disconnect</Text>
            </Pressable>
          </View>

          <View style={styles.sectionHeader}>
            <View style={styles.sectionHeading}>
              <Camera size={15} color="#0867E8" />
              <Text style={styles.sectionTitle}>Scenes / camera angles</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={isBusy}
              onPress={() => {
                const client = clientRef.current;
                if (client) void refreshControls(client).catch((refreshError: unknown) => {
                  setError(getErrorMessage(refreshError));
                });
              }}
              style={styles.refreshButton}
            >
              <RefreshCw size={15} color="#0867E8" />
              <Text style={styles.refreshText}>Refresh</Text>
            </Pressable>
          </View>
          <View style={styles.sceneList}>
            {scenes.map((scene) => (
              <Pressable
                accessibilityRole="button"
                disabled={isBusy}
                key={scene.sceneName}
                onPress={() => changeScene(scene.sceneName)}
                style={[styles.sceneChip, scene.sceneName === activeScene && styles.sceneChipActive]}
              >
                <Text style={[styles.sceneChipText, scene.sceneName === activeScene && styles.sceneChipTextActive]}>
                  {scene.sceneName}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>Graphics, scoreboard & camera sources</Text>
          </View>
          {sceneItems.length ? sceneItems.map((item) => (
            <View style={styles.sourceRow} key={`${activeScene}:${item.sceneItemId}`}>
              <Text numberOfLines={2} style={styles.rowLabel}>{item.sourceName}</Text>
              <Switch
                disabled={isBusy}
                onValueChange={(enabled) => toggleSource(item, enabled)}
                value={item.sceneItemEnabled}
                trackColor={{ false: '#CBD5E1', true: '#8BB7F2' }}
                thumbColor={item.sceneItemEnabled ? '#0867E8' : '#F8FAFC'}
              />
            </View>
          )) : <Text style={styles.emptyText}>No sources in this scene.</Text>}

          <View style={styles.audioSection}>
            <Text style={styles.sectionTitle}>Microphone & desktop audio</Text>
            {audioInputs.length ? audioInputs.map((input) => (
              <View style={styles.sourceRow} key={input.inputName}>
                <Text numberOfLines={2} style={styles.rowLabel}>{input.inputName}</Text>
                <Switch
                  disabled={isBusy}
                  onValueChange={(unmuted) => toggleAudio(input, !unmuted)}
                  value={!input.inputMuted}
                  trackColor={{ false: '#CBD5E1', true: '#8BB7F2' }}
                  thumbColor={!input.inputMuted ? '#0867E8' : '#F8FAFC'}
                />
              </View>
            )) : <Text style={styles.emptyText}>No global audio sources are configured in the encoder.</Text>}
          </View>

          <View style={styles.streamRow}>
            <View>
              <Text style={styles.sectionTitle}>Stream</Text>
              <Text style={styles.streamStatus}>
                {streamReconnecting ? 'Reconnecting…' : streamActive ? 'LIVE' : 'Not live'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={isBusy || streamReconnecting}
              onPress={streamActive ? confirmStopStream : startStream}
              style={[
                styles.streamButton,
                streamActive ? styles.stopButton : styles.startButton,
                (isBusy || streamReconnecting) && styles.buttonDisabled,
              ]}
            >
              {streamActive ? <Square size={15} color="#FFFFFF" /> : <Play size={15} color="#FFFFFF" />}
              <Text style={styles.streamButtonText}>{streamActive ? 'Stop stream' : 'Start stream'}</Text>
            </Pressable>
          </View>
        </>
      )}

      {error ? <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text> : null}
      <Text style={styles.footerText}>
        Only use this on a trusted network. PRISM Mobile does not expose the desktop WebSocket controls.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E1E8F2',
    borderRadius: 17,
    padding: 15,
    marginTop: 16,
  },
  header: { flexDirection: 'row', alignItems: 'center' },
  headerIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#EDF4FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  headerCopy: { flex: 1 },
  title: { color: '#102443', fontSize: 13, fontWeight: '900' },
  subtitle: { color: '#71809A', fontSize: 10, marginTop: 3 },
  statusDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#94A3B8' },
  statusDotConnected: { backgroundColor: '#16A36A' },
  helpText: { color: '#71809A', fontSize: 11, lineHeight: 17, marginTop: 13, marginBottom: 12 },
  connectionFields: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  hostField: { flex: 1 },
  portField: { width: 92 },
  label: { color: '#425570', fontSize: 10, fontWeight: '800', marginBottom: 5 },
  input: {
    minHeight: 42,
    borderWidth: 1,
    borderColor: '#DCE4EF',
    borderRadius: 10,
    paddingHorizontal: 11,
    color: '#102443',
    fontSize: 12,
    backgroundColor: '#FBFCFE',
  },
  primaryButton: {
    height: 44,
    borderRadius: 11,
    backgroundColor: '#0867E8',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  buttonDisabled: { opacity: 0.5 },
  connectedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 13,
    marginBottom: 15,
  },
  connectedLabel: { color: '#168353', fontSize: 10, fontWeight: '800', flex: 1 },
  disconnectButton: { paddingVertical: 6, paddingHorizontal: 8 },
  disconnectText: { color: '#C34C55', fontSize: 10, fontWeight: '800' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 12, marginBottom: 8 },
  sectionTitle: { color: '#102443', fontSize: 11, fontWeight: '900' },
  refreshButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 5 },
  refreshText: { color: '#0867E8', fontSize: 10, fontWeight: '800' },
  sceneList: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 4 },
  sceneChip: {
    borderWidth: 1,
    borderColor: '#DCE4EF',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  sceneChipActive: { borderColor: '#0867E8', backgroundColor: '#EDF4FF' },
  sceneChipText: { color: '#52647D', fontSize: 10, fontWeight: '700' },
  sceneChipTextActive: { color: '#0867E8', fontWeight: '900' },
  sourceRow: {
    minHeight: 43,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderColor: '#EEF2F7',
    gap: 10,
  },
  rowLabel: { flex: 1, color: '#425570', fontSize: 11, fontWeight: '700' },
  emptyText: { color: '#71809A', fontSize: 10, lineHeight: 15, paddingVertical: 8 },
  audioSection: { marginTop: 15 },
  streamRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderColor: '#EEF2F7',
    marginTop: 14,
    paddingTop: 13,
  },
  streamStatus: { color: '#71809A', fontSize: 10, marginTop: 4 },
  streamButton: {
    minHeight: 40,
    borderRadius: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  startButton: { backgroundColor: '#16A36A' },
  stopButton: { backgroundColor: '#C34C55' },
  streamButtonText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },
  errorText: { color: '#B4232D', fontSize: 10, lineHeight: 15, marginTop: 11 },
  footerText: { color: '#8896A9', fontSize: 9, lineHeight: 14, marginTop: 12 },
});
