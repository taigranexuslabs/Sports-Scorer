import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraType, CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { ArrowLeft, ArrowRight, Camera, ChevronRight, ImagePlus, MonitorPlay, Plus, Radio, X } from 'lucide-react-native';
import { callback } from 'react-native-nitro-modules';
import { requestRtmpPermissions, RtmpPublisherView, type RtmpPublisherViewMethods } from 'react-native-nitro-rtmp-publisher';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, UIManager, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppLogo } from '../components/AppLogo';
import { InningsScore, Match, formatDelivery, formatOvers, getBattingTeam, getFieldingTeam } from '../../score-engine';
import { createRtmpStreamUrl } from '../services/rtmpStream';

const STORAGE_KEY = 'sports-scorer-broadcast-settings-v1';

type Destination = 'YouTube' | 'Facebook' | 'Custom RTMP';
type OverlayLook = 'Standard' | 'Strip' | 'Pavilion' | 'Neon' | 'Classic';
type DashboardTheme = 'Midnight' | 'Cricket Blue' | 'Broadcaster';

type BroadcastSettings = {
  destination: Destination;
  streamKey: string;
  rtmpUrl: string;
  streamUrl: string;
  overlayLook: OverlayLook;
  dashboardTheme: DashboardTheme;
  tournamentLogo: string;
  teamALogo: string;
  teamBLogo: string;
  sponsorLogo: string;
  showSponsor: boolean;
  showMatchTime: boolean;
  showRunRate: boolean;
  autoGraphics: boolean;
};

const DEFAULTS: BroadcastSettings = {
  destination: 'YouTube',
  streamKey: '',
  rtmpUrl: '',
  streamUrl: 'rtmp://a.rtmp.youtube.com/live2',
  overlayLook: 'Standard',
  dashboardTheme: 'Cricket Blue',
  tournamentLogo: '',
  teamALogo: '',
  teamBLogo: '',
  sponsorLogo: '',
  showSponsor: true,
  showMatchTime: true,
  showRunRate: true,
  autoGraphics: true,
};

const DESTINATIONS: Destination[] = ['YouTube', 'Facebook', 'Custom RTMP'];
const LOOKS: OverlayLook[] = ['Standard', 'Strip', 'Pavilion', 'Neon', 'Classic'];
const THEMES: DashboardTheme[] = ['Midnight', 'Cricket Blue', 'Broadcaster'];

export function BroadcastControlScreen({
  onClose,
  match,
  score,
}: {
  onClose: () => void;
  match: Match | null;
  score: InningsScore | null;
}) {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<CameraView>(null);
  const publisherRef = useRef<RtmpPublisherViewMethods | null>(null);
  const pendingStreamUrl = useRef<string | null>(null);
  const streamRequested = useRef(false);
  const facingRef = useRef<CameraType>('back');
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [microphonePermission, requestMicrophonePermission] = useMicrophonePermissions();
  const [settings, setSettings] = useState<BroadcastSettings>(DEFAULTS);
  const [facing, setFacing] = useState<CameraType>('back');
  const [cameraOn, setCameraOn] = useState(false);
  const [recording, setRecording] = useState(false);
  const [publisherMounted, setPublisherMounted] = useState(false);
  const [streamStatus, setStreamStatus] = useState<'idle' | 'connecting' | 'live' | 'reconnecting' | 'failed'>('idle');
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewScene, setPreviewScene] = useState<'Live score' | 'Match preview' | 'Over summary' | 'Batting card' | 'Scorecard' | 'Result card'>('Live score');
  const [connectedDevices, setConnectedDevices] = useState([
    { id: 'camera-main', name: 'Main pitch camera', role: 'Program', status: 'Connected' },
  ]);

  useEffect(() => {
    facingRef.current = facing;
  }, [facing]);

  const publisherHybridRef = useMemo(() => callback((publisher: RtmpPublisherViewMethods) => {
    publisherRef.current = publisher;
    publisher.setOnConnectionEvent((event) => {
      if (event === 'connectionStarted') setStreamStatus('connecting');
      if (event === 'connectionSuccess') setStreamStatus('live');
      if (event === 'disconnect') setStreamStatus(streamRequested.current ? 'reconnecting' : 'idle');
      if (event === 'connectionFailed') {
        setStreamStatus('failed');
        streamRequested.current = false;
        Alert.alert('Stream connection failed', 'Check the stream URL, key, and network connection.');
      }
    });

    try {
      const rotation = publisher.getCameraOrientation();
      const videoReady = publisher.prepareVideo(1920, 1080, 30, 6_000_000, 2, rotation);
      const audioReady = publisher.prepareAudio(128_000, 44_100, true);
      if (!videoReady || !audioReady) {
        setPublisherMounted(false);
        setStreamStatus('failed');
        Alert.alert('Encoder setup failed', 'This device could not prepare the live video and audio encoders.');
        return;
      }

      publisher.setAutoReconnect(5, 3_000);
      publisher.setAdaptiveBitrate(6_000_000, 20, 10);
      publisher.startPreview(facingRef.current, 1920, 1080);

      const streamUrl = pendingStreamUrl.current;
      if (streamUrl) publisher.startStream(streamUrl);
    } catch {
      setPublisherMounted(false);
      setStreamStatus('failed');
      Alert.alert('Encoder setup failed', 'The native streaming encoder could not be initialized.');
    }
  }), []);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (!saved) return;
      try {
        setSettings({ ...DEFAULTS, ...(JSON.parse(saved) as Partial<BroadcastSettings>) });
      } catch {
        setSettings(DEFAULTS);
      }
    });
  }, []);

  useEffect(() => {
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings)).catch(() => undefined);
  }, [settings]);

  useEffect(() => {
    if (!settings.autoGraphics || !match) return;
    const lastDelivery = match.events[match.events.length - 1];
    let nextScene: typeof previewScene | null = null;
    if (match.status === 'complete') {
      nextScene = 'Result card';
    } else if (lastDelivery?.dismissed) {
      nextScene = 'Batting card';
    } else if (lastDelivery?.batterRuns === 4 || lastDelivery?.batterRuns === 6) {
      nextScene = 'Over summary';
    }
    if (!nextScene) return;
    const timer = setTimeout(() => setPreviewScene(nextScene), 0);
    return () => clearTimeout(timer);
  }, [match, settings.autoGraphics]);

  const update = <K extends keyof BroadcastSettings>(key: K, value: BroadcastSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const teamAName = match?.teamA || 'Team A';
  const teamBName = match?.teamB || 'Team B';
  const battingName = match ? getBattingTeam(match) : 'Batting team';
  const fieldingName = match ? getFieldingTeam(match) : 'Fielding team';
  const battingScore = score?.runs ?? 0;
  const battingWickets = score?.wickets ?? 0;
  const battingOvers = formatOvers(score?.legalBalls ?? 0);
  const striker = score ? score.batterStats[score.striker] : null;
  const nonStriker = score ? score.batterStats[score.nonStriker] : null;
  const currentRunRate = score && score.legalBalls > 0
    ? ((score.runs / score.legalBalls) * 6).toFixed(2)
    : '0.00';
  const requiredRuns = match?.target !== undefined && score
    ? Math.max(0, match.target - score.runs)
    : 0;
  const remainingBalls = match && score
    ? Math.max(0, match.oversLimit * 6 - score.legalBalls)
    : 0;
  const requiredRunRate = requiredRuns > 0 && remainingBalls > 0
    ? ((requiredRuns / remainingBalls) * 6).toFixed(2)
    : '0.00';
  const recentDeliveries = match?.events.slice(-6) ?? [];

  const resultTitle = (() => {
    if (!match || !score) return 'Match result';
    if (match.innings === 2 && match.target !== undefined) {
      if (score.runs >= match.target) {
        const wicketsRemaining = 10 - score.wickets;
        return `${battingName} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`;
      }
      if (match.inningsOneScore !== undefined) {
        const margin = match.inningsOneScore - score.runs;
        if (margin === 0) return 'Match tied';
        return `${fieldingName} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    }
    return 'Match complete';
  })();

  const ensurePermissions = async () => {
    if (!cameraPermission?.granted) {
      const result = await requestCameraPermission();
      if (!result.granted) {
        Alert.alert('Camera permission needed', 'Enable camera access to preview match coverage.');
        return false;
      }
    }
    if (!microphonePermission?.granted) {
      await requestMicrophonePermission();
    }
    return true;
  };

  const toggleCamera = async () => {
    if (cameraOn) {
      setCameraOn(false);
      return;
    }
    if (await ensurePermissions()) setCameraOn(true);
  };

  const toggleRecording = async () => {
    if (!cameraOn) {
      Alert.alert('Camera is off', 'Turn on the camera preview before recording.');
      return;
    }
    if (recording) {
      cameraRef.current?.stopRecording();
      setRecording(false);
      return;
    }
    setRecording(true);
    try {
      const result = await cameraRef.current?.recordAsync({ maxDuration: 60 * 60 });
      if (result?.uri) {
        Alert.alert('Recording saved', 'The match recording is available in this device session.');
      }
    } catch {
      Alert.alert('Recording stopped', 'The recording could not be completed.');
    } finally {
      setRecording(false);
    }
  };

  const takePhoto = async () => {
    if (!cameraOn) {
      Alert.alert('Camera is off', 'Turn on the camera preview before capturing a frame.');
      return;
    }
    const photo = await cameraRef.current?.takePictureAsync({ quality: 0.8 });
    if (photo?.uri) Alert.alert('Frame captured', 'Match frame captured successfully.');
  };

  const pickImage = async (key: 'tournamentLogo' | 'teamALogo' | 'teamBLogo' | 'sponsorLogo') => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.85,
    });
    if (!result.canceled) update(key, result.assets[0].uri);
  };

  const connectDevice = () => {
    const count = connectedDevices.length + 1;
    setConnectedDevices((current) => [
      ...current,
      { id: `camera-${count}`, name: `Camera ${count}`, role: count === 2 ? 'Replay' : 'Angle', status: 'Standby' },
    ]);
  };

  const stopBroadcast = () => {
    streamRequested.current = false;
    pendingStreamUrl.current = null;
    publisherRef.current?.stopStream();
    publisherRef.current?.stopPreview();
    publisherRef.current = null;
    setPublisherMounted(false);
    setStreamStatus('idle');
  };

  const toggleLive = async () => {
    if (publisherMounted) {
      stopBroadcast();
      return;
    }
    if (Platform.OS === 'web') {
      Alert.alert('Native build required', 'In-app live streaming is available in Android and iOS development builds.');
      return;
    }
    if (!UIManager.getViewManagerConfig('RtmpPublisherView')) {
      Alert.alert('Development build required', 'Create and install a SportsScorer development build to use the native streaming encoder. Expo Go does not include it.');
      return;
    }

    const baseUrl = settings.destination === 'Custom RTMP' ? settings.rtmpUrl : settings.streamUrl;
    let streamUrl: string;
    try {
      streamUrl = createRtmpStreamUrl(baseUrl, settings.streamKey);
    } catch (error) {
      Alert.alert('Stream details required', error instanceof Error ? error.message : 'Enter a valid stream URL and key.');
      return;
    }

    try {
      const permissions = await requestRtmpPermissions();
      if (!permissions.granted) {
        Alert.alert('Permissions required', 'Camera and microphone access are required to start a live stream.');
        return;
      }
    } catch {
      Alert.alert('Native build required', 'The streaming module is unavailable. Install a SportsScorer development build, then try again.');
      return;
    }

    if (recording) {
      cameraRef.current?.stopRecording();
      setRecording(false);
    }
    if (cameraOn) setCameraOn(false);
    pendingStreamUrl.current = streamUrl;
    streamRequested.current = true;
    setStreamStatus('connecting');
    setPublisherMounted(true);
  };

  useEffect(() => () => {
    streamRequested.current = false;
    publisherRef.current?.stopStream();
    publisherRef.current?.stopPreview();
  }, []);

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.backButton}><ArrowLeft size={23} color="#102443" /></Pressable>
        <AppLogo size={38} />
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>Broadcast Control</Text>
          <Text style={styles.headerSubtitle}>Cameras, live destinations and graphics</Text>
        </View>
        <View style={styles.liveBadge}>
          <View style={[styles.liveDot, streamStatus === 'live' && styles.liveDotActive]} />
          <Text style={styles.liveText}>
            {streamStatus === 'live' ? 'LIVE' : streamStatus === 'connecting' || streamStatus === 'reconnecting' ? 'CONNECTING' : 'PREVIEW'}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 32 + insets.bottom }]}>
        <View style={styles.previewCard}>
          {publisherMounted ? (
            <RtmpPublisherView
              style={styles.camera}
              forceHardwareCodec
              videoCodec="h264"
              audioCodec="aac"
              aspectRatioMode="fill"
              mirrorPreview={false}
              mirrorStream={false}
              thermalWarningThreshold="severe"
              audioSource="camcorder"
              noiseSuppression={false}
              autoRotateStream
              streamMode="balanced"
              foregroundServiceTitle="SportsScorer Live"
              foregroundServiceText="Streaming match video"
              foregroundServiceIcon=""
              pictureInPictureEnabled={false}
              hybridRef={publisherHybridRef}
            />
          ) : cameraOn && !previewVisible ? (
            <CameraView ref={cameraRef} style={styles.camera} facing={facing} mode="video" />
          ) : !cameraOn ? (
            <View style={styles.previewPlaceholder}>
              <Camera size={30} color="#66809F" />
              <Text style={styles.previewTitle}>Camera preview</Text>
              <Text style={styles.previewCopy}>Turn on a camera to preview and record</Text>
            </View>
          ) : (
            <View style={styles.previewPlaceholder}>
              <Text style={styles.previewCopy}>Camera preview is shown in the full match preview</Text>
            </View>
          )}
          {publisherMounted && !previewVisible ? (
            <View style={styles.cameraControls}>
              <Pressable style={styles.cameraButton} onPress={() => publisherRef.current?.switchCamera()}>
                <Text style={styles.cameraButtonText}>Flip</Text>
              </Pressable>
              <Text style={styles.cameraButtonText}>LIVE CAMERA</Text>
            </View>
          ) : cameraOn && !previewVisible ? (
            <View style={styles.cameraControls}>
              <Pressable style={styles.cameraButton} onPress={() => setFacing((current) => current === 'back' ? 'front' : 'back')}>
                <Text style={styles.cameraButtonText}>Flip</Text>
              </Pressable>
              <Pressable style={[styles.recordButton, recording && styles.recordButtonActive]} onPress={toggleRecording}>
                <Text style={styles.recordButtonText}>{recording ? 'STOP' : 'REC'}</Text>
              </Pressable>
              <Pressable style={styles.cameraButton} onPress={takePhoto}><Text style={styles.cameraButtonText}>Frame</Text></Pressable>
            </View>
          ) : null}
        </View>

        <View style={styles.matchSyncCard}>
          <View style={[styles.matchSyncDot, match && styles.matchSyncDotActive]} />
          <View style={styles.matchSyncCopy}>
            <Text style={styles.matchSyncTitle}>{match ? 'Live match connected' : 'No active match'}</Text>
            <Text style={styles.matchSyncMeta}>
              {match && score
                ? `${match.teamA} vs ${match.teamB} · ${battingName} ${battingScore}/${battingWickets} (${battingOvers})`
                : 'Start or resume a match to send live scoring data'}
            </Text>
          </View>
        </View>

        <View style={styles.actionRow}>
          <Pressable
            style={[styles.outlineButton, cameraOn && styles.outlineButtonActive]}
            onPress={publisherMounted ? () => publisherRef.current?.switchCamera() : toggleCamera}
          >
            <Text style={[styles.outlineButtonText, cameraOn && styles.outlineButtonTextActive]}>
              {publisherMounted ? 'Flip Camera' : cameraOn ? 'Turn Camera Off' : 'Turn Camera On'}
            </Text>
          </Pressable>
          <Pressable style={styles.goLiveButton} onPress={() => void toggleLive()}>
            <Radio size={16} color="#FFFFFF" />
            <Text style={styles.goLiveText}>{publisherMounted ? 'Stop Live' : 'Go Live'}</Text>
          </Pressable>
        </View>

        <Pressable style={styles.previewButton} onPress={() => setPreviewVisible(true)}>
          <View style={styles.previewButtonIcon}><MonitorPlay size={19} color="#0867E8" /></View>
          <View style={styles.previewButtonCopy}>
            <Text style={styles.previewButtonTitle}>Live match preview</Text>
            <Text style={styles.previewButtonSubtitle}>Check the full broadcast output before going live</Text>
          </View>
          <ChevronRight size={19} color="#8A99AD" />
        </Pressable>

        <Text style={styles.sectionTitle}>Live destination</Text>
        <View style={styles.choiceRow}>
          {DESTINATIONS.map((item) => (
            <Pressable
              key={item}
              onPress={() => {
                update('destination', item);
                update('streamUrl', item === 'YouTube'
                  ? 'rtmp://a.rtmp.youtube.com/live2'
                  : item === 'Facebook'
                    ? 'rtmps://live-api-s.facebook.com:443/rtmp/'
                    : settings.rtmpUrl);
              }}
              style={[styles.choice, settings.destination === item && styles.choiceActive]}
            >
              <Text style={[styles.choiceText, settings.destination === item && styles.choiceTextActive]}>{item}</Text>
            </Pressable>
          ))}
        </View>
        {settings.destination === 'Custom RTMP' ? (
          <TextInput value={settings.rtmpUrl} onChangeText={(value) => update('rtmpUrl', value)} placeholder="rtmp://server/live" placeholderTextColor="#96A3B6" style={styles.input} autoCapitalize="none" />
        ) : null}
        {settings.destination !== 'Custom RTMP' ? (
          <>
            <View style={styles.encoderField}>
              <Text style={styles.fieldLabel}>Stream URL</Text>
              <View style={styles.encoderValueRow}>
                <Text numberOfLines={1} style={styles.encoderValue}>{settings.streamUrl}</Text>
                <Pressable
                  accessibilityRole="button"
                  style={styles.copyButton}
                  onPress={() => void Clipboard.setStringAsync(settings.streamUrl).then(() => Alert.alert('Copied', 'Stream URL copied to the clipboard.'))}
                >
                  <Text style={styles.copyButtonText}>Copy</Text>
                </Pressable>
              </View>
            </View>
          </>
        ) : null}
        <View style={styles.encoderField}>
          <Text style={styles.fieldLabel}>Stream key</Text>
          <View style={styles.encoderValueRow}>
            <TextInput
              value={settings.streamKey}
              onChangeText={(value) => update('streamKey', value)}
              placeholder={`${settings.destination} stream key`}
              placeholderTextColor="#96A3B6"
              style={styles.encoderInput}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Pressable
              accessibilityRole="button"
              style={styles.copyButton}
              onPress={() => void Clipboard.setStringAsync(settings.streamKey).then(() => {
                if (settings.streamKey.trim()) Alert.alert('Copied', 'Stream key copied to the clipboard.');
                else Alert.alert('No stream key', 'Paste the stream key into this field first.');
              })}
            >
              <Text style={styles.copyButtonText}>Copy</Text>
            </Pressable>
          </View>
        </View>
        <View style={styles.encoderNotice}>
          <Text style={styles.encoderNoticeTitle}>Native RTMP publisher</Text>
          <Text style={styles.encoderNoticeCopy}>
            Go Live publishes camera video from an Android or iOS development build. Output is currently 1080p camera-only; 4K device detection and burned-in score graphics are not enabled yet.
          </Text>
        </View>

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>Connected devices</Text>
          <Pressable onPress={connectDevice} style={styles.addDeviceButton}><Plus size={14} color="#0867E8" /><Text style={styles.addLink}>Add device</Text></Pressable>
        </View>
        {connectedDevices.map((device) => (
          <View key={device.id} style={styles.deviceRow}>
            <View style={styles.deviceIcon}><Camera size={18} color="#0867E8" /></View>
            <View style={styles.deviceCopy}>
              <Text style={styles.deviceName}>{device.name}</Text>
              <Text style={styles.deviceMeta}>{device.role} · {device.status}</Text>
            </View>
            <Pressable style={styles.deviceButton}><Text style={styles.deviceButtonText}>{device.role === 'Program' ? 'Program' : 'Preview'}</Text></Pressable>
          </View>
        ))}

        <Text style={styles.sectionTitle}>Score dashboard</Text>
        <Text style={styles.fieldLabel}>Dashboard theme</Text>
        <View style={styles.choiceRow}>
          {THEMES.map((item) => (
            <Pressable key={item} onPress={() => update('dashboardTheme', item)} style={[styles.themeChoice, settings.dashboardTheme === item && styles.themeChoiceActive]}>
              <View style={[
                styles.themePreview,
                item === 'Midnight' && styles.themePreviewMidnight,
                item === 'Cricket Blue' && styles.themePreviewBlue,
                item === 'Broadcaster' && styles.themePreviewBroadcaster,
              ]}>
                <View style={[
                  styles.themePreviewHeader,
                  item === 'Midnight' && styles.themePreviewHeaderMidnight,
                  item === 'Cricket Blue' && styles.themePreviewHeaderBlue,
                  item === 'Broadcaster' && styles.themePreviewHeaderBroadcaster,
                ]}>
                  <View style={[
                    styles.themePreviewMark,
                    item === 'Broadcaster' && styles.themePreviewMarkBroadcaster,
                  ]} />
                  <View style={styles.themePreviewHeaderLine} />
                  <View style={styles.themePreviewHeaderDot} />
                </View>
                <View style={styles.themePreviewBody}>
                  <View style={[
                    styles.themePreviewScoreCard,
                    item === 'Midnight' && styles.themePreviewScoreCardMidnight,
                    item === 'Broadcaster' && styles.themePreviewScoreCardBroadcaster,
                  ]}>
                    <View style={[
                      styles.themePreviewScoreAccent,
                      item === 'Broadcaster' && styles.themePreviewScoreAccentBroadcaster,
                    ]} />
                    <Text style={[
                      styles.themePreviewScoreText,
                      item === 'Midnight' && styles.themePreviewTextLight,
                      item === 'Broadcaster' && styles.themePreviewTextGold,
                    ]}>178/6</Text>
                    <View style={styles.themePreviewMiniLine} />
                  </View>
                  <View style={styles.themePreviewSideCard}>
                    <View style={[styles.themePreviewSideLine, item === 'Broadcaster' && styles.themePreviewSideLineGold]} />
                    <View style={[styles.themePreviewSideLine, styles.themePreviewSideLineShort, item === 'Broadcaster' && styles.themePreviewSideLineGold]} />
                  </View>
                </View>
              </View>
              <Text style={[styles.choiceText, settings.dashboardTheme === item && styles.choiceTextActive]}>{item}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.fieldLabel}>Score overlay look</Text>
        <View style={styles.lookChoiceRow}>
          {LOOKS.map((item) => (
            <Pressable key={item} onPress={() => update('overlayLook', item)} style={[styles.lookChoice, settings.overlayLook === item && styles.choiceActive]}>
              <View style={[
                styles.lookPreview,
                item === 'Strip' && styles.lookPreviewStrip,
                item === 'Pavilion' && styles.lookPreviewPavilion,
                item === 'Neon' && styles.lookPreviewNeon,
                item === 'Classic' && styles.lookPreviewClassic,
              ]}>
                <View style={styles.lookPreviewTeams}>
                  <Text style={[styles.lookPreviewTeam, item === 'Classic' && styles.lookPreviewClassicText]}>A</Text>
                  <Text style={[styles.lookPreviewScore, item === 'Neon' && styles.lookPreviewNeonText, item === 'Classic' && styles.lookPreviewClassicText]}>178/6</Text>
                  <Text style={[styles.lookPreviewTeam, item === 'Classic' && styles.lookPreviewClassicText]}>B</Text>
                  <Text style={[styles.lookPreviewScore, item === 'Neon' && styles.lookPreviewNeonText, item === 'Classic' && styles.lookPreviewClassicText]}>140/8</Text>
                </View>
                <View style={[
                  styles.lookPreviewAccent,
                  item === 'Strip' && styles.lookPreviewAccentStrip,
                  item === 'Pavilion' && styles.lookPreviewAccentPavilion,
                  item === 'Neon' && styles.lookPreviewAccentNeon,
                  item === 'Classic' && styles.lookPreviewAccentClassic,
                ]} />
              </View>
              <Text style={[styles.choiceText, settings.overlayLook === item && styles.choiceTextActive]}>{item}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Branding</Text>
        <Text style={styles.fieldLabel}>Team logos</Text>
        <View style={styles.brandGrid}>
          <Pressable style={styles.brandCard} onPress={() => pickImage('teamALogo')}>
            {settings.teamALogo ? <Image source={{ uri: settings.teamALogo }} style={styles.brandImage} /> : <View style={styles.uploadIcon}><Text style={styles.teamLogoInitial}>A</Text></View>}
            <Text style={styles.brandLabel}>{settings.teamALogo ? 'Team A logo' : 'Upload Team A logo'}</Text>
          </Pressable>
          <Pressable style={styles.brandCard} onPress={() => pickImage('teamBLogo')}>
            {settings.teamBLogo ? <Image source={{ uri: settings.teamBLogo }} style={styles.brandImage} /> : <View style={[styles.uploadIcon, styles.teamBUploadIcon]}><Text style={styles.teamLogoInitial}>B</Text></View>}
            <Text style={styles.brandLabel}>{settings.teamBLogo ? 'Team B logo' : 'Upload Team B logo'}</Text>
          </Pressable>
        </View>
        <Text style={[styles.fieldLabel, styles.brandSubheading]}>Tournament & sponsor graphics</Text>
        <View style={styles.brandGrid}>
          <Pressable style={styles.brandCard} onPress={() => pickImage('tournamentLogo')}>
            {settings.tournamentLogo ? <Image source={{ uri: settings.tournamentLogo }} style={styles.brandImage} /> : <View style={styles.uploadIcon}><ImagePlus size={19} color="#0867E8" /></View>}
            <Text style={styles.brandLabel}>{settings.tournamentLogo ? 'Tournament logo' : 'Upload tournament logo'}</Text>
          </Pressable>
          <Pressable style={styles.brandCard} onPress={() => pickImage('sponsorLogo')}>
            {settings.sponsorLogo ? <Image source={{ uri: settings.sponsorLogo }} style={styles.brandImage} /> : <View style={styles.uploadIcon}><ImagePlus size={19} color="#0867E8" /></View>}
            <Text style={styles.brandLabel}>{settings.sponsorLogo ? 'Sponsor logo' : 'Upload sponsor logo'}</Text>
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>Overlay elements</Text>
        <View style={styles.settingRow}>
          <View style={styles.settingCopy}>
            <Text style={styles.settingLabel}>Automatic graphics</Text>
            <Text style={styles.settingMeta}>Show result, wicket, four and six graphics automatically</Text>
          </View>
          <Switch value={settings.autoGraphics} onValueChange={(value) => update('autoGraphics', value)} trackColor={{ false: '#CDD6E5', true: '#86B1F6' }} thumbColor={settings.autoGraphics ? '#0867E8' : '#F7F9FC'} />
        </View>
        {([
          ['showSponsor', 'Sponsor ticker'],
          ['showMatchTime', 'Match clock'],
          ['showRunRate', 'Required run rate'],
        ] as const).map(([key, label]) => (
          <View key={key} style={styles.settingRow}>
            <Text style={styles.settingLabel}>{label}</Text>
            <Switch value={settings[key]} onValueChange={(value) => update(key, value)} trackColor={{ false: '#CDD6E5', true: '#86B1F6' }} thumbColor={settings[key] ? '#0867E8' : '#F7F9FC'} />
          </View>
        ))}
      </ScrollView>

      <Modal
        visible={previewVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setPreviewVisible(false)}
      >
        <View style={styles.previewModalBackdrop}>
          <View style={styles.previewModalHeader}>
            <View>
              <Text style={styles.previewModalEyebrow}>PRODUCTION PREVIEW</Text>
              <Text style={styles.previewModalTitle}>Full match output</Text>
            </View>
            <Pressable style={styles.previewCloseButton} onPress={() => setPreviewVisible(false)}>
              <X size={20} color="#FFFFFF" />
            </Pressable>
          </View>

          <View style={styles.sceneChoiceRow}>
            {(['Live score', 'Match preview', 'Over summary', 'Batting card', 'Scorecard', 'Result card'] as const).map((scene) => (
              <Pressable
                key={scene}
                onPress={() => setPreviewScene(scene)}
                style={[styles.sceneChoice, previewScene === scene && styles.sceneChoiceActive]}
              >
                <Text style={[styles.sceneChoiceText, previewScene === scene && styles.sceneChoiceTextActive]}>
                  {scene}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.broadcastCanvas}>
            {cameraOn ? (
              <CameraView ref={cameraRef} style={styles.previewCamera} facing={facing} mode="video" />
            ) : (
              <View style={styles.broadcastFallback}>
                <View style={styles.fallbackPitch}>
                  <View style={styles.pitchStrip} />
                  <View style={styles.pitchStripSmall} />
                </View>
                <Text style={styles.fallbackText}>MAIN CAMERA PREVIEW</Text>
              </View>
            )}

            {previewScene === 'Match preview' ? (
              <View style={styles.matchPreviewGraphic}>
                <View style={styles.matchPreviewTop}>
                  <Text style={styles.matchPreviewKicker}>{match?.tournament || 'TOURNAMENT'} · MATCH {match?.matchFormat || 'LIVE'}</Text>
                  <View style={styles.matchPreviewTeams}>
                    <View style={styles.matchPreviewTeam}>
                      {settings.teamALogo ? <Image source={{ uri: settings.teamALogo }} style={styles.matchPreviewLogo} /> : <View style={styles.matchPreviewLogoFallback}><Text style={styles.matchPreviewInitial}>{teamAName.slice(0, 1)}</Text></View>}
                      <Text numberOfLines={2} style={styles.matchPreviewTeamName}>{teamAName}</Text>
                    </View>
                    <View style={styles.matchPreviewVersus}><Text style={styles.matchPreviewVersusText}>V</Text></View>
                    <View style={styles.matchPreviewTeam}>
                      {settings.teamBLogo ? <Image source={{ uri: settings.teamBLogo }} style={styles.matchPreviewLogo} /> : <View style={[styles.matchPreviewLogoFallback, styles.matchPreviewLogoFallbackB]}><Text style={styles.matchPreviewInitial}>{teamBName.slice(0, 1)}</Text></View>}
                      <Text numberOfLines={2} style={styles.matchPreviewTeamName}>{teamBName}</Text>
                    </View>
                  </View>
                  <Text style={styles.matchPreviewVenue}>{match?.venue || 'VENUE'} · {match?.matchDate || 'MATCH DAY'}</Text>
                </View>
              </View>
            ) : null}

            {previewScene === 'Batting card' ? (
              <View style={styles.battingGraphic}>
                <View style={styles.battingGraphicHeader}>
                  <Text style={styles.battingGraphicTitle}>{battingName.toUpperCase()}</Text>
                  <Text style={styles.battingGraphicScore}>{battingScore}/{battingWickets} · {battingOvers} OV</Text>
                </View>
                <View style={styles.battingGraphicRow}>
                  <Text style={styles.battingGraphicName}>{score?.striker || 'Striker'} *</Text>
                  <Text style={styles.battingGraphicStat}>{striker?.runs ?? 0} <Text style={styles.battingGraphicMuted}>{striker?.balls ?? 0} balls</Text></Text>
                </View>
                <View style={styles.battingGraphicRow}>
                  <Text style={styles.battingGraphicName}>{score?.nonStriker || 'Partner'}</Text>
                  <Text style={styles.battingGraphicStat}>{nonStriker?.runs ?? 0} <Text style={styles.battingGraphicMuted}>{nonStriker?.balls ?? 0} balls</Text></Text>
                </View>
                <View style={styles.battingGraphicFooter}>
                  <Text style={styles.battingGraphicMeta}>CRR {currentRunRate}</Text>
                  {match?.target ? <Text style={styles.battingGraphicMeta}>NEED {requiredRuns} OFF {remainingBalls}</Text> : null}
                </View>
              </View>
            ) : null}

            {previewScene === 'Scorecard' ? (
              <View style={styles.scorecardGraphic}>
                <View style={styles.scorecardHeader}>
                  <Text style={styles.scorecardTeam}>{battingName.toUpperCase()}</Text>
                  <Text style={styles.scorecardMain}>{battingScore}-{battingWickets}</Text>
                </View>
                <View style={styles.scorecardSubHeader}>
                  <Text style={[styles.scorecardSubText, { flex: 1, textAlign: 'left', width: 'auto' }]}>BATTER</Text>
                  <Text style={styles.scorecardSubText}>R</Text>
                  <Text style={styles.scorecardSubText}>B</Text>
                </View>
                {[score?.striker, score?.nonStriker].filter((name): name is string => Boolean(name)).map((name) => {
                  const player = score?.batterStats[name];
                  return (
                    <View key={name} style={styles.scorecardRow}>
                      <Text numberOfLines={1} style={styles.scorecardName}>{name}</Text>
                      <Text style={styles.scorecardStat}>{player?.runs ?? 0}</Text>
                      <Text style={styles.scorecardStat}>{player?.balls ?? 0}</Text>
                    </View>
                  );
                })}
                <View style={styles.scorecardFooter}>
                  <Text style={styles.scorecardFooterText}>EXTRAS {score?.extras ?? 0}</Text>
                  <Text style={styles.scorecardFooterText}>OVERS {battingOvers}</Text>
                  <Text style={styles.scorecardTotal}>{battingScore}-{battingWickets}</Text>
                </View>
              </View>
            ) : null}

            {previewScene === 'Result card' ? (
              <View style={styles.resultPreviewCard}>
                <Text style={styles.resultPreviewEyebrow}>MATCH RESULT</Text>
                <Text style={styles.resultPreviewTitle}>{resultTitle}</Text>
              </View>
            ) : null}

            {previewScene === 'Over summary' ? (
              <View
                style={[
                  styles.overSummaryCard,
                  settings.overlayLook === 'Strip' && styles.overSummaryStrip,
                  settings.overlayLook === 'Pavilion' && styles.overSummaryPavilion,
                  settings.overlayLook === 'Neon' && styles.overSummaryNeon,
                  settings.overlayLook === 'Classic' && styles.overSummaryClassic,
                ]}
              >
                <View style={styles.overSummaryHeading}>
                  <Text style={[styles.overSummaryLabel, settings.overlayLook === 'Classic' && styles.overSummaryTextClassic]}>
                    OVER {Math.floor((score?.legalBalls ?? 0) / 6)} COMPLETE
                  </Text>
                  <Text style={[styles.overSummaryTotal, settings.overlayLook === 'Classic' && styles.overSummaryTextClassic]}>
                    {battingScore}/{battingWickets} · {battingName.toUpperCase()}
                  </Text>
                </View>
                <View style={styles.overSummaryFooter}>
                  <View style={styles.overSummaryTransition}>
                    <Text style={[styles.overSummaryScore, settings.overlayLook === 'Classic' && styles.overSummaryTextClassic]}>{battingOvers} OV</Text>
                    <ArrowRight size={12} color={settings.overlayLook === 'Classic' ? '#6E422B' : '#FFFFFF'} />
                    <Text style={[styles.overSummaryScore, settings.overlayLook === 'Classic' && styles.overSummaryTextClassic]}>{battingScore}/{battingWickets}</Text>
                  </View>
                  <View style={styles.overSummaryBalls}>
                    {(recentDeliveries.length ? recentDeliveries : []).map((delivery, index) => {
                      const ball = formatDelivery(delivery);
                      return (
                      <View key={`summary-${delivery.id}-${index}`} style={[styles.overSummaryBall, settings.overlayLook === 'Neon' && styles.overSummaryBallNeon, settings.overlayLook === 'Classic' && styles.overSummaryBallClassic, delivery.dismissed && styles.overSummaryBallWicket]}>
                        <Text style={[styles.overSummaryBallText, delivery.dismissed && styles.overSummaryBallWicketText]}>{ball}</Text>
                      </View>
                      );
                    })}
                  </View>
                </View>
              </View>
            ) : null}

            {(previewScene === 'Live score' || previewScene === 'Over summary') ? (
              <View
                style={[
                  styles.liveScoreboard,
                  settings.overlayLook === 'Strip' && styles.liveScoreboardStrip,
                  settings.overlayLook === 'Pavilion' && styles.liveScoreboardPavilion,
                  settings.overlayLook === 'Neon' && styles.liveScoreboardNeon,
                  settings.overlayLook === 'Classic' && styles.liveScoreboardClassic,
                ]}
              >
                <View style={styles.scoreboardTeamsBlock}>
                  <View style={styles.scoreboardTeamRow}>
                    {settings.teamALogo ? (
                      <Image source={{ uri: settings.teamALogo }} style={styles.scoreboardTeamLogo} />
                    ) : (
                      <View style={[styles.scoreboardTeamLogoFallback, styles.teamALogoFallback]}>
                        <Text style={styles.scoreboardTeamLogoText}>{teamAName.slice(0, 1).toUpperCase()}</Text>
                      </View>
                    )}
                    <Text style={[styles.scoreboardTeamName, settings.overlayLook === 'Neon' && styles.scoreboardTeamNeon, settings.overlayLook === 'Classic' && styles.scoreboardTeamClassic]}>{teamAName.slice(0, 3).toUpperCase()}</Text>
                    <Text style={[styles.scoreboardScore, styles.scoreboardTeamScore, settings.overlayLook === 'Classic' && styles.scoreboardScoreClassic]}>
                      {match?.battingTeam === 'A' ? `${battingScore}/${battingWickets}` : `${match?.inningsOneScore ?? 0}/${match?.innings === 1 ? 0 : 0}`}
                    </Text>
                    <Text style={[styles.scoreboardOvers, settings.overlayLook === 'Neon' && styles.scoreboardOversNeon, settings.overlayLook === 'Classic' && styles.scoreboardOversClassic]}>{match?.battingTeam === 'A' ? battingOvers : '—'}</Text>
                  </View>
                  <View style={styles.scoreboardTeamRow}>
                    {settings.teamBLogo ? (
                      <Image source={{ uri: settings.teamBLogo }} style={styles.scoreboardTeamLogo} />
                    ) : (
                      <View style={[styles.scoreboardTeamLogoFallback, styles.teamBLogoFallback]}>
                        <Text style={styles.scoreboardTeamLogoText}>{teamBName.slice(0, 1).toUpperCase()}</Text>
                      </View>
                    )}
                    <Text style={[styles.scoreboardTeamName, settings.overlayLook === 'Neon' && styles.scoreboardTeamNeon, settings.overlayLook === 'Classic' && styles.scoreboardTeamClassic]}>{teamBName.slice(0, 3).toUpperCase()}</Text>
                    <Text style={[styles.scoreboardScore, styles.scoreboardTeamScore, settings.overlayLook === 'Classic' && styles.scoreboardScoreClassic]}>
                      {match?.battingTeam === 'B' ? `${battingScore}/${battingWickets}` : `${match?.inningsOneScore ?? 0}/${match?.innings === 1 ? 0 : 0}`}
                    </Text>
                    <Text style={[styles.scoreboardOvers, settings.overlayLook === 'Neon' && styles.scoreboardOversNeon, settings.overlayLook === 'Classic' && styles.scoreboardOversClassic]}>{match?.battingTeam === 'B' ? battingOvers : '—'}</Text>
                  </View>
                </View>

                {previewScene === 'Live score' ? (
                  <View style={styles.scoreboardDetailBlock}>
                    <Text style={[styles.scoreboardDetailName, settings.overlayLook === 'Classic' && styles.scoreboardDetailClassic]}>
                      {score?.striker ?? 'Striker'} {striker?.runs ?? 0} ({striker?.balls ?? 0})
                    </Text>
                    <Text style={[styles.scoreboardDetailName, settings.overlayLook === 'Classic' && styles.scoreboardDetailClassic]}>
                      {score?.nonStriker ?? 'Partner'} {nonStriker?.runs ?? 0} ({nonStriker?.balls ?? 0})
                    </Text>
                    <Text style={[styles.scoreboardDetailMeta, settings.overlayLook === 'Neon' && styles.scoreboardMetaNeon, settings.overlayLook === 'Classic' && styles.scoreboardMetaClassic]}>
                      {match?.bowler ?? 'Bowler'}  •  CRR {currentRunRate}
                    </Text>
                  </View>
                ) : previewScene === 'Over summary' ? (
                  <View style={styles.scoreboardDetailBlock}>
                    <Text style={[styles.scoreboardDetailName, settings.overlayLook === 'Classic' && styles.scoreboardDetailClassic]}>{match?.target ? 'CHASE STATUS' : 'INNINGS STATUS'}</Text>
                    <Text style={[styles.scoreboardDetailName, settings.overlayLook === 'Classic' && styles.scoreboardDetailClassic]}>
                      {match?.target ? `${battingName.toUpperCase()} NEED ${requiredRuns} OFF ${remainingBalls}` : `${battingName.toUpperCase()} ${battingScore}/${battingWickets}`}
                    </Text>
                    <Text style={[styles.scoreboardDetailMeta, settings.overlayLook === 'Neon' && styles.scoreboardMetaNeon, settings.overlayLook === 'Classic' && styles.scoreboardMetaClassic]}>
                      {match?.target ? `REQUIRED RATE ${requiredRunRate}` : `CURRENT RATE ${currentRunRate}`}
                    </Text>
                  </View>
                ) : null}

                {settings.showMatchTime ? (
                  <View style={[styles.clockBlock, settings.overlayLook === 'Classic' && styles.clockBlockClassic]}>
                    <Text style={styles.clockText}>LIVE</Text>
                    <Text style={[styles.clockTime, settings.overlayLook === 'Classic' && styles.clockTimeClassic]}>02:14:36</Text>
                  </View>
                ) : null}

                {settings.showSponsor && settings.sponsorLogo ? (
                  <View style={[styles.sponsorSlot, settings.overlayLook === 'Classic' && styles.sponsorSlotClassic]}>
                    <Image source={{ uri: settings.sponsorLogo }} style={styles.sponsorImage} />
                  </View>
                ) : settings.showSponsor ? (
                  <View style={[styles.sponsorSlot, settings.overlayLook === 'Classic' && styles.sponsorSlotClassic]}>
                    <Text style={styles.sponsorText}>SPONSOR</Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            {settings.showRunRate && previewScene === 'Live score' ? (
              <View style={styles.runRateBadge}>
                <Text style={styles.runRateLabel}>TARGET 215</Text>
                <Text style={styles.runRateValue}>NEED 37 • 8 BALLS</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.previewFooter}>
            <View style={styles.previewThemeBadge}>
              <Text style={styles.previewThemeText}>{settings.dashboardTheme.toUpperCase()} THEME</Text>
            </View>
            <Text style={styles.previewFooterCopy}>{settings.overlayLook} scoreboard • 16:9 broadcast</Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F3F6FB' },
  header: { minHeight: 78, paddingHorizontal: 16, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderColor: '#E5EBF4' },
  backButton: { width: 34, height: 38, justifyContent: 'center' },
  headerCopy: { flex: 1 },
  headerTitle: { color: '#102443', fontSize: 17, fontWeight: '900' },
  headerSubtitle: { color: '#71809A', fontSize: 10, marginTop: 3 },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: '#D8E0EC', borderRadius: 14, paddingHorizontal: 8, paddingVertical: 6 },
  liveBadgeActive: { borderColor: '#F2A6A6', backgroundColor: '#FFF0F0' },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#98A4B7' },
  liveDotActive: { backgroundColor: '#ED3B48' },
  liveText: { color: '#7B8799', fontSize: 8, fontWeight: '900' },
  liveTextActive: { color: '#D92D39' },
  content: { paddingHorizontal: 16, paddingTop: 14 },
  previewCard: { height: 220, borderRadius: 18, overflow: 'hidden', backgroundColor: '#0B1526' },
  matchSyncCard: { minHeight: 58, borderRadius: 14, borderWidth: 1, borderColor: '#DDE6F2', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, marginTop: 10 },
  matchSyncDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#AAB5C6', marginRight: 10 },
  matchSyncDotActive: { backgroundColor: '#22C55E' },
  matchSyncCopy: { flex: 1 },
  matchSyncTitle: { color: '#102443', fontSize: 12, fontWeight: '800' },
  matchSyncMeta: { color: '#71809A', fontSize: 10, marginTop: 3 },
  camera: { flex: 1 },
  previewPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  previewTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', marginTop: 8 },
  previewCopy: { color: '#9FB0C7', fontSize: 10, marginTop: 4 },
  cameraControls: { position: 'absolute', left: 12, right: 12, bottom: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cameraButton: { width: 58, height: 38, borderRadius: 12, backgroundColor: 'rgba(10,20,38,0.72)', alignItems: 'center', justifyContent: 'center' },
  cameraButtonText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  recordButton: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#FFFFFF', borderWidth: 4, borderColor: '#ED3B48', alignItems: 'center', justifyContent: 'center' },
  recordButtonActive: { backgroundColor: '#ED3B48' },
  recordButtonText: { color: '#ED3B48', fontSize: 9, fontWeight: '900' },
  actionRow: { flexDirection: 'row', gap: 9, marginTop: 10 },
  outlineButton: { flex: 1, height: 46, borderRadius: 12, borderWidth: 1, borderColor: '#D7E0EC', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  outlineButtonActive: { backgroundColor: '#EDF4FF', borderColor: '#B1CFFF' },
  outlineButtonText: { color: '#53627A', fontSize: 11, fontWeight: '800' },
  outlineButtonTextActive: { color: '#0867E8' },
  goLiveButton: { flex: 1, height: 46, borderRadius: 12, backgroundColor: '#0867E8', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 },
  goLiveButtonActive: { backgroundColor: '#D92D39' },
  goLiveText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  previewButton: { height: 64, marginTop: 10, borderRadius: 14, borderWidth: 1, borderColor: '#C9D8EC', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  previewButtonIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#EAF2FF', alignItems: 'center', justifyContent: 'center' },
  previewButtonCopy: { flex: 1, marginLeft: 10 },
  previewButtonTitle: { color: '#102443', fontSize: 12, fontWeight: '900' },
  previewButtonSubtitle: { color: '#7D899C', fontSize: 9, marginTop: 3 },
  sectionTitle: { color: '#102443', fontSize: 15, fontWeight: '900', marginTop: 20, marginBottom: 9 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  addDeviceButton: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 16 },
  addLink: { color: '#0867E8', fontSize: 10, fontWeight: '800' },
  choiceRow: { flexDirection: 'row', gap: 7, marginBottom: 8 },
  encoderField: { marginTop: 8 },
  encoderValueRow: { height: 46, borderRadius: 11, borderWidth: 1, borderColor: '#DEE6F1', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  encoderValue: { flex: 1, paddingHorizontal: 12, color: '#102443', fontSize: 11, fontWeight: '600' },
  encoderInput: { flex: 1, height: 44, paddingHorizontal: 12, color: '#102443', fontSize: 12 },
  copyButton: { height: 32, minWidth: 58, borderRadius: 8, backgroundColor: '#EDF4FF', alignItems: 'center', justifyContent: 'center', marginRight: 7 },
  copyButtonText: { color: '#0867E8', fontSize: 10, fontWeight: '800' },
  encoderNotice: { borderRadius: 11, backgroundColor: '#FFF7E8', borderWidth: 1, borderColor: '#F3D7A3', paddingHorizontal: 12, paddingVertical: 10, marginTop: 10 },
  encoderNoticeTitle: { color: '#72501C', fontSize: 11, fontWeight: '800' },
  encoderNoticeCopy: { color: '#866A3A', fontSize: 10, lineHeight: 15, marginTop: 3 },
  choice: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DEE6F1', paddingHorizontal: 5 },
  choiceActive: { backgroundColor: '#EAF2FF', borderColor: '#AFCBFF' },
  choiceText: { color: '#5D6B82', fontSize: 9, fontWeight: '800', textAlign: 'center' },
  choiceTextActive: { color: '#0867E8' },
  lookChoiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 8 },
  lookChoice: { width: '31%', minHeight: 66, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DEE6F1', paddingHorizontal: 5, paddingVertical: 5, gap: 5 },
  lookPreview: { width: '96%', height: 28, borderRadius: 4, backgroundColor: '#071C3A', borderWidth: 1, borderColor: '#29476E', overflow: 'hidden', justifyContent: 'center' },
  lookPreviewStrip: { height: 22, borderRadius: 1, borderLeftWidth: 3, borderLeftColor: '#D1A83E' },
  lookPreviewPavilion: { height: 27, borderRadius: 10, borderWidth: 2, borderColor: '#D1A83E', backgroundColor: '#17355A' },
  lookPreviewNeon: { height: 25, borderRadius: 7, borderColor: '#53F28B', backgroundColor: '#091113' },
  lookPreviewClassic: { height: 25, borderRadius: 2, borderTopWidth: 3, borderTopColor: '#A54F28', borderColor: '#C4A77A', backgroundColor: '#F1E5C8' },
  lookPreviewTeams: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', paddingHorizontal: 3 },
  lookPreviewTeam: { color: '#8EB3E9', fontSize: 5, fontWeight: '900' },
  lookPreviewScore: { color: '#FFFFFF', fontSize: 5, fontWeight: '900' },
  lookPreviewNeonText: { color: '#53F28B' },
  lookPreviewClassicText: { color: '#6E422B' },
  lookPreviewAccent: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 2, backgroundColor: '#0867E8' },
  lookPreviewAccentStrip: { height: 2, backgroundColor: '#D1A83E' },
  lookPreviewAccentPavilion: { height: 3, backgroundColor: '#D1A83E' },
  lookPreviewAccentNeon: { height: 2, backgroundColor: '#53F28B' },
  lookPreviewAccentClassic: { height: 2, backgroundColor: '#A54F28' },
  input: { height: 46, borderRadius: 11, borderWidth: 1, borderColor: '#DEE6F1', backgroundColor: '#FFFFFF', paddingHorizontal: 12, color: '#102443', marginTop: 7, fontSize: 12 },
  deviceRow: { height: 62, borderRadius: 13, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5EBF4', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', marginBottom: 7 },
  deviceIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#EDF4FF', alignItems: 'center', justifyContent: 'center' },
  deviceCopy: { flex: 1, marginLeft: 9 },
  deviceName: { color: '#102443', fontSize: 11, fontWeight: '800' },
  deviceMeta: { color: '#7D899C', fontSize: 9, marginTop: 3 },
  deviceButton: { borderWidth: 1, borderColor: '#C8D7EC', borderRadius: 9, paddingHorizontal: 9, height: 31, alignItems: 'center', justifyContent: 'center' },
  deviceButtonText: { color: '#0867E8', fontSize: 8, fontWeight: '800' },
  fieldLabel: { color: '#697891', fontSize: 9, fontWeight: '800', marginBottom: 6 },
  themeChoice: { flex: 1, minWidth: 0, height: 91, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DEE6F1', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 4, paddingVertical: 5 },
  themeChoiceActive: { borderColor: '#87AFF0', backgroundColor: '#F2F7FF' },
  themePreview: { width: '100%', height: 54, borderRadius: 6, backgroundColor: '#F1F5FB', padding: 3, overflow: 'hidden' },
  themePreviewMidnight: { backgroundColor: '#0B172A' },
  themePreviewBlue: { backgroundColor: '#EAF2FF' },
  themePreviewBroadcaster: { backgroundColor: '#171717', borderWidth: 1, borderColor: '#B99645' },
  themePreviewHeader: { height: 10, borderRadius: 3, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 3, gap: 3, backgroundColor: '#CBD8EA' },
  themePreviewHeaderMidnight: { backgroundColor: '#172A45' },
  themePreviewHeaderBlue: { backgroundColor: '#0867E8' },
  themePreviewHeaderBroadcaster: { backgroundColor: '#090909' },
  themePreviewMark: { width: 5, height: 5, borderRadius: 2, backgroundColor: '#0867E8' },
  themePreviewMarkBroadcaster: { backgroundColor: '#E6C35C' },
  themePreviewHeaderLine: { width: 18, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.82)' },
  themePreviewHeaderDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF', marginLeft: 'auto' },
  themePreviewBody: { flex: 1, flexDirection: 'row', gap: 3, paddingTop: 3 },
  themePreviewScoreCard: { flex: 1.2, borderRadius: 3, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', overflow: 'hidden', paddingRight: 3 },
  themePreviewScoreCardMidnight: { backgroundColor: '#172A45' },
  themePreviewScoreCardBroadcaster: { backgroundColor: '#27231A', borderWidth: 1, borderColor: '#705B2A' },
  themePreviewScoreAccent: { width: 2, height: '100%', backgroundColor: '#0867E8', marginRight: 3 },
  themePreviewScoreAccentBroadcaster: { backgroundColor: '#E6C35C' },
  themePreviewScoreText: { color: '#102443', fontSize: 6, fontWeight: '900' },
  themePreviewTextLight: { color: '#FFFFFF' },
  themePreviewTextGold: { color: '#F0D98D' },
  themePreviewMiniLine: { width: 9, height: 2, borderRadius: 1, backgroundColor: '#9BBDF2', marginLeft: 'auto' },
  themePreviewSideCard: { flex: 0.8, borderRadius: 3, backgroundColor: '#FFFFFF', justifyContent: 'center', gap: 3, paddingHorizontal: 3 },
  themePreviewSideLine: { width: '80%', height: 2, borderRadius: 1, backgroundColor: '#A8B6CA' },
  themePreviewSideLineShort: { width: '52%' },
  themePreviewSideLineGold: { backgroundColor: '#C4A34C' },
  brandGrid: { flexDirection: 'row', gap: 9 },
  brandSubheading: { marginTop: 12 },
  brandCard: { flex: 1, height: 105, borderRadius: 13, borderWidth: 1, borderStyle: 'dashed', borderColor: '#C5D1E2', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  uploadIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#EDF4FF', alignItems: 'center', justifyContent: 'center' },
  teamBUploadIcon: { backgroundColor: '#FFF4E4' },
  teamLogoInitial: { color: '#0867E8', fontSize: 13, fontWeight: '800' },
  brandImage: { width: '82%', height: 65, resizeMode: 'contain' },
  brandLabel: { color: '#66758D', fontSize: 8, fontWeight: '800', marginTop: 6, textAlign: 'center' },
  settingRow: { height: 48, paddingHorizontal: 12, borderRadius: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5EBF4', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 7 },
  settingLabel: { color: '#53627A', fontSize: 11, fontWeight: '700' },
  settingCopy: { flex: 1, paddingRight: 10 },
  settingMeta: { color: '#8794A7', fontSize: 8, marginTop: 2 },
  previewModalBackdrop: { flex: 1, backgroundColor: '#07111F', paddingTop: 18, paddingHorizontal: 12 },
  previewModalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, paddingHorizontal: 4 },
  previewModalEyebrow: { color: '#78A9F5', fontSize: 8, fontWeight: '900', letterSpacing: 1.4 },
  previewModalTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '900', marginTop: 3 },
  previewCloseButton: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#18283B', alignItems: 'center', justifyContent: 'center' },
  sceneChoiceRow: { flexDirection: 'row', gap: 6, marginTop: 14, marginBottom: 10 },
  sceneChoice: { flex: 1, height: 36, borderRadius: 9, backgroundColor: '#142237', borderWidth: 1, borderColor: '#263954', alignItems: 'center', justifyContent: 'center' },
  sceneChoiceActive: { backgroundColor: '#0D5FCB', borderColor: '#4A91F2' },
  sceneChoiceText: { color: '#9FB0C7', fontSize: 8, fontWeight: '800' },
  sceneChoiceTextActive: { color: '#FFFFFF' },
  broadcastCanvas: { height: 220, borderRadius: 14, overflow: 'hidden', backgroundColor: '#1A2B38', alignSelf: 'stretch' },
  matchPreviewGraphic: { position: 'absolute', left: 18, right: 18, top: 24, bottom: 24, borderRadius: 12, backgroundColor: 'rgba(7,28,58,0.96)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', padding: 10, justifyContent: 'center' },
  matchPreviewTop: { alignItems: 'center' },
  matchPreviewKicker: { color: '#8FBCFF', fontSize: 8, fontWeight: '900', letterSpacing: 0.8, marginBottom: 8 },
  matchPreviewTeams: { flexDirection: 'row', alignItems: 'center', width: '100%' },
  matchPreviewTeam: { flex: 1, alignItems: 'center' },
  matchPreviewLogo: { width: 34, height: 34, borderRadius: 17, resizeMode: 'contain', backgroundColor: '#FFFFFF', marginBottom: 5 },
  matchPreviewLogoFallback: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#0867E8', alignItems: 'center', justifyContent: 'center', marginBottom: 5 },
  matchPreviewLogoFallbackB: { backgroundColor: '#D18B2C' },
  matchPreviewInitial: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  matchPreviewTeamName: { maxWidth: 110, color: '#FFFFFF', fontSize: 10, lineHeight: 13, fontWeight: '900', textAlign: 'center', textTransform: 'uppercase' },
  matchPreviewVersus: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginHorizontal: 5 },
  matchPreviewVersusText: { color: '#102443', fontSize: 12, fontWeight: '900' },
  matchPreviewVenue: { color: '#C6D5EC', fontSize: 8, fontWeight: '700', marginTop: 9, textAlign: 'center' },
  battingGraphic: { position: 'absolute', left: 16, right: 16, bottom: 16, borderRadius: 10, backgroundColor: 'rgba(7,28,58,0.96)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' },
  battingGraphicHeader: { height: 38, backgroundColor: '#0B4F9C', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  battingGraphicTitle: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  battingGraphicScore: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  battingGraphicRow: { height: 34, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.12)' },
  battingGraphicName: { flex: 1, color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
  battingGraphicStat: { color: '#FFFFFF', fontSize: 11, fontWeight: '900', marginLeft: 8 },
  battingGraphicMuted: { color: '#AFC1DB', fontSize: 8, fontWeight: '600' },
  battingGraphicFooter: { height: 29, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  battingGraphicMeta: { color: '#FFC53D', fontSize: 8, fontWeight: '900' },
  scorecardGraphic: { position: 'absolute', left: 12, right: 12, top: 14, bottom: 14, borderRadius: 9, backgroundColor: 'rgba(16,42,31,0.97)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', overflow: 'hidden' },
  scorecardHeader: { height: 44, backgroundColor: '#2E4F25', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  scorecardTeam: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  scorecardMain: { color: '#FFFFFF', fontSize: 17, fontWeight: '900' },
  scorecardSubHeader: { height: 20, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.16)' },
  scorecardSubText: { width: 28, color: '#C7D5C0', fontSize: 7, fontWeight: '900', textAlign: 'right' },
  scorecardSubTextFirst: { flex: 1 },
  scorecardRow: { height: 18, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' },
  scorecardName: { flex: 1, color: '#FFFFFF', fontSize: 8, fontWeight: '700' },
  scorecardStat: { width: 28, color: '#FFFFFF', fontSize: 8, fontWeight: '800', textAlign: 'right' },
  scorecardFooter: { height: 26, marginTop: 'auto', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FFFFFF' },
  scorecardFooterText: { color: '#102443', fontSize: 8, fontWeight: '900' },
  scorecardTotal: { color: '#102443', fontSize: 12, fontWeight: '900' },
  previewCamera: { flex: 1 },
  broadcastFallback: { flex: 1, backgroundColor: '#2C4738', alignItems: 'center', justifyContent: 'center' },
  fallbackPitch: { position: 'absolute', width: '58%', height: '65%', backgroundColor: '#4E7D4F', borderRadius: 140, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-8deg' }] },
  pitchStrip: { width: '72%', height: '16%', backgroundColor: '#C7B98A', borderWidth: 1, borderColor: '#EBE4CA' },
  pitchStripSmall: { position: 'absolute', width: '16%', height: '44%', backgroundColor: '#E0D3AA' },
  fallbackText: { position: 'absolute', top: 12, right: 12, color: 'rgba(255,255,255,0.72)', fontSize: 7, fontWeight: '900', letterSpacing: 1 },
  liveScoreboard: { position: 'absolute', left: 8, right: 8, bottom: 8, height: 64, borderRadius: 4, backgroundColor: '#071C3A', flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  liveScoreboardStrip: { bottom: 12, height: 54, borderRadius: 2, borderLeftWidth: 5, borderLeftColor: '#D1A83E' },
  liveScoreboardPavilion: { left: 18, right: 18, bottom: 8, height: 68, borderRadius: 18, borderWidth: 2, borderColor: '#D1A83E' },
  liveScoreboardNeon: { backgroundColor: '#091113', borderRadius: 10, borderWidth: 1, borderColor: '#53F28B', shadowColor: '#53F28B', shadowOpacity: 0.65, shadowRadius: 8, elevation: 5 },
  liveScoreboardClassic: { backgroundColor: '#F1E5C8', borderRadius: 3, borderTopWidth: 3, borderTopColor: '#A54F28', shadowColor: '#000000', shadowOpacity: 0.3, shadowRadius: 5, elevation: 5 },
  overSummaryCard: { position: 'absolute', top: 10, left: 10, right: 10, height: 54, borderRadius: 8, backgroundColor: 'rgba(7,28,58,0.94)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.24)', paddingHorizontal: 9, justifyContent: 'center' },
  overSummaryStrip: { borderRadius: 2, borderLeftWidth: 4, borderLeftColor: '#D1A83E' },
  overSummaryPavilion: { left: 20, right: 20, borderRadius: 14, borderColor: '#D1A83E', borderWidth: 2 },
  overSummaryNeon: { backgroundColor: 'rgba(5,14,12,0.96)', borderColor: '#53F28B', shadowColor: '#53F28B', shadowOpacity: 0.6, shadowRadius: 7, elevation: 4 },
  overSummaryClassic: { backgroundColor: 'rgba(241,229,200,0.97)', borderColor: '#A54F28', borderRadius: 3 },
  overSummaryHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  overSummaryLabel: { color: '#AFC9F1', fontSize: 6, fontWeight: '900', letterSpacing: 0.8 },
  overSummaryTotal: { color: '#FFFFFF', fontSize: 7, fontWeight: '900' },
  overSummaryTextClassic: { color: '#6E422B' },
  overSummaryFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  overSummaryTransition: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  overSummaryScore: { color: '#FFFFFF', fontSize: 8, fontWeight: '900' },
  overSummaryBalls: { flexDirection: 'row', gap: 3 },
  overSummaryBall: { width: 15, height: 15, borderRadius: 8, backgroundColor: '#E6EDF7', alignItems: 'center', justifyContent: 'center' },
  overSummaryBallNeon: { backgroundColor: '#B7FFCE' },
  overSummaryBallClassic: { borderRadius: 3, backgroundColor: '#D8C19A' },
  overSummaryBallWicket: { backgroundColor: '#E9434F' },
  overSummaryBallText: { color: '#102443', fontSize: 6, fontWeight: '900' },
  overSummaryBallWicketText: { color: '#FFFFFF' },
  scoreboardTeamsBlock: { width: 136, height: '100%', justifyContent: 'center', paddingHorizontal: 5, borderRightWidth: 1, borderRightColor: 'rgba(255,255,255,0.12)' },
  scoreboardTeamRow: { height: 23, flexDirection: 'row', alignItems: 'center', gap: 3 },
  scoreboardTeamLogo: { width: 16, height: 16, borderRadius: 8, resizeMode: 'contain', backgroundColor: '#FFFFFF' },
  scoreboardTeamLogoFallback: { width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  teamALogoFallback: { backgroundColor: '#0867E8' },
  teamBLogoFallback: { backgroundColor: '#D18B2C' },
  scoreboardTeamLogoText: { color: '#FFFFFF', fontSize: 7, fontWeight: '900' },
  scoreboardTeamName: { color: '#AFC9F1', fontSize: 7, fontWeight: '900', letterSpacing: 0.7 },
  scoreboardTeamNeon: { color: '#53F28B' },
  scoreboardTeamClassic: { color: '#8E4729' },
  scoreboardScore: { color: '#FFFFFF', fontSize: 17, fontWeight: '900' },
  scoreboardTeamScore: { fontSize: 8, marginLeft: 'auto' },
  scoreboardScoreClassic: { color: '#241C13' },
  scoreboardOvers: { color: '#B9CBE5', fontSize: 8, fontWeight: '700', marginLeft: 5 },
  scoreboardOversNeon: { color: '#53F28B' },
  scoreboardOversClassic: { color: '#75563D' },
  scoreboardDetailBlock: { flex: 1, height: '100%', justifyContent: 'center', paddingHorizontal: 8 },
  scoreboardDetailName: { color: '#FFFFFF', fontSize: 7, fontWeight: '800', lineHeight: 11 },
  scoreboardDetailClassic: { color: '#241C13' },
  scoreboardDetailMeta: { color: '#90A9CB', fontSize: 6, marginTop: 2 },
  scoreboardMetaNeon: { color: '#80DCA3' },
  scoreboardMetaClassic: { color: '#75563D' },
  previewBallRow: { flexDirection: 'row', gap: 3, marginTop: 5 },
  previewBall: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#E6EDF7', alignItems: 'center', justifyContent: 'center' },
  previewBallNeon: { backgroundColor: '#B7FFCE' },
  previewBallClassic: { backgroundColor: '#D8C19A', borderRadius: 3 },
  previewBallWicket: { backgroundColor: '#E9434F' },
  previewBallText: { color: '#102443', fontSize: 7, fontWeight: '900' },
  previewBallWicketText: { color: '#FFFFFF' },
  clockBlock: { width: 50, height: '100%', alignItems: 'center', justifyContent: 'center', borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.12)' },
  clockBlockClassic: { borderLeftColor: 'rgba(36,28,19,0.22)' },
  clockText: { color: '#EF5964', fontSize: 6, fontWeight: '900', letterSpacing: 0.8 },
  clockTime: { color: '#FFFFFF', fontSize: 7, fontWeight: '800', marginTop: 3 },
  clockTimeClassic: { color: '#241C13' },
  sponsorSlot: { width: 58, height: '100%', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginLeft: 2 },
  sponsorSlotClassic: { backgroundColor: '#E1D2B2' },
  sponsorImage: { width: '88%', height: '72%', resizeMode: 'contain' },
  sponsorText: { color: '#8A96A8', fontSize: 6, fontWeight: '900', letterSpacing: 0.5 },
  runRateBadge: { position: 'absolute', right: 8, top: 8, borderRadius: 7, backgroundColor: 'rgba(7,28,58,0.92)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', paddingHorizontal: 8, paddingVertical: 6 },
  runRateLabel: { color: '#E6EFFA', fontSize: 6, fontWeight: '900', textAlign: 'right' },
  runRateValue: { color: '#78A9F5', fontSize: 7, fontWeight: '900', marginTop: 2, textAlign: 'right' },
  resultPreviewCard: { position: 'absolute', left: 28, right: 28, top: 58, borderRadius: 12, backgroundColor: 'rgba(7,28,58,0.94)', alignItems: 'center', paddingVertical: 18 },
  resultPreviewEyebrow: { color: '#78A9F5', fontSize: 7, fontWeight: '900', letterSpacing: 1 },
  resultPreviewTitle: { color: '#FFFFFF', fontSize: 13, fontWeight: '900', marginTop: 6, textAlign: 'center' },
  previewFooter: { height: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  previewThemeBadge: { height: 30, borderRadius: 9, backgroundColor: '#17283D', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  previewThemeText: { color: '#78A9F5', fontSize: 7, fontWeight: '900', letterSpacing: 0.6 },
  previewFooterCopy: { color: '#8496AD', fontSize: 8 },
});
