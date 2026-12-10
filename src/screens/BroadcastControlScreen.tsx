import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { ArrowLeft, Check, Copy, ExternalLink, Link2, Radio, Share2 } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OverlayGraphicsEditor } from '../components/OverlayGraphicsEditor';
import { ObsRemoteControlPanel } from '../components/ObsRemoteControlPanel';
import { InningsScore, Match, formatOvers } from '../../score-engine';
import {
  createDefaultOverlayBranding,
  createOverlaySession,
  createOverlaySnapshot,
  getOverlaySetupError,
  nextOverlayRevision,
  OverlayAssetKey,
  OverlayBranding,
  publishOverlaySnapshot,
  revokeOverlaySession,
  uploadOverlayAsset,
} from '../services/overlay';

const SESSION_STORAGE_KEY = 'sports-scorer-overlay-session-v1';
const BRANDING_STORAGE_KEY = 'sports-scorer-overlay-branding-v1';

type SavedOverlaySession = {
  token: string;
  sessionId: string;
  writeToken: string;
  url: string;
  expiresAt: string;
};

function isSavedOverlaySession(value: unknown): value is SavedOverlaySession {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SavedOverlaySession>;
  return (
    typeof candidate.token === 'string' &&
    typeof candidate.sessionId === 'string' &&
    typeof candidate.writeToken === 'string' &&
    typeof candidate.url === 'string' &&
    typeof candidate.expiresAt === 'string'
  );
}

function isOverlayBranding(value: unknown): value is OverlayBranding {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<OverlayBranding>;
  const assetKeys = ['match-logo', 'team-a', 'team-b', 'sponsor-1', 'sponsor-2', 'sponsor-3'];
  return (
    ['blue', 'green', 'gold', 'violet'].includes(candidate.theme || '') &&
    ['broadcast', 'compact', 'premium', 'split', 'ticker', 'neon'].includes(candidate.layout || '') &&
    typeof candidate.tournament === 'string' &&
    typeof candidate.venue === 'string' &&
    typeof candidate.matchDate === 'string' &&
    typeof candidate.teamAName === 'string' &&
    typeof candidate.teamBName === 'string' &&
    (candidate.matchLogo === undefined || candidate.matchLogo === null || candidate.matchLogo === 'match-logo') &&
    (candidate.assetVersions === undefined ||
      (candidate.assetVersions !== null &&
        typeof candidate.assetVersions === 'object' &&
        !Array.isArray(candidate.assetVersions) &&
        Object.entries(candidate.assetVersions).every(([key, version]) =>
          assetKeys.includes(key) && Number.isSafeInteger(version),
        ))) &&
    (candidate.teamALogo === null || assetKeys.includes(candidate.teamALogo || '')) &&
    (candidate.teamBLogo === null || assetKeys.includes(candidate.teamBLogo || '')) &&
    Array.isArray(candidate.sponsors) &&
    candidate.sponsors.length === 3 &&
    candidate.sponsors.every((sponsor) =>
      sponsor &&
      typeof sponsor.name === 'string' &&
      (sponsor.assetKey === null || assetKeys.includes(sponsor.assetKey || '')),
    )
  );
}

export function BroadcastControlScreen({
  isVisible,
  onClose,
  match,
  score,
}: {
  isVisible: boolean;
  onClose: () => void;
  match: Match | null;
  score: InningsScore | null;
}) {
  const insets = useSafeAreaInsets();
  const [storedSession, setStoredSession] = useState<{
    key: string;
    value: SavedOverlaySession | null;
  } | null>(null);
  const [storedBranding, setStoredBranding] = useState<{
    key: string;
    value: OverlayBranding;
  } | null>(null);
  const [encoderTarget, setEncoderTarget] = useState<'obs' | 'prism'>('obs');
  const [working, setWorking] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [errorState, setErrorState] = useState<{ key: string | null; message: string } | null>(null);
  const setupError = getOverlaySetupError();
  const storageKey = match?.localId ? `${SESSION_STORAGE_KEY}:${match.localId}` : null;
  const brandingStorageKey = match?.localId ? `${BRANDING_STORAGE_KEY}:${match.localId}` : null;
  const hasMatch = Boolean(match);
  const teamA = match?.teamA || '';
  const teamB = match?.teamB || '';
  const tournament = match?.tournament || '';
  const venue = match?.venue;
  const matchDate = match?.matchDate;
  const defaultBranding = useMemo(
    () => hasMatch ? createDefaultOverlayBranding({ teamA, teamB, tournament, venue, matchDate }) : null,
    [hasMatch, teamA, teamB, tournament, venue, matchDate],
  );
  const session = storageKey && storedSession?.key === storageKey ? storedSession.value : null;
  const branding = brandingStorageKey && storedBranding?.key === brandingStorageKey
    ? storedBranding.value
    : defaultBranding;
  const brandingReady = !brandingStorageKey || storedBranding?.key === brandingStorageKey;
  const loadingSession = Boolean(storageKey && storedSession?.key !== storageKey);
  const errorMessage = errorState?.key === storageKey ? errorState.message : '';

  const snapshot = useMemo(
    () => match && score && branding ? createOverlaySnapshot(match, score, branding) : null,
    [match, score, branding],
  );
  const currentRunRate = score && score.legalBalls > 0
    ? ((score.runs / score.legalBalls) * 6).toFixed(2)
    : '0.00';

  useEffect(() => {
    let active = true;
    if (!storageKey) {
      return () => {
        active = false;
      };
    }

    AsyncStorage.getItem(storageKey)
      .then((saved) => {
        if (!active) return;
        if (!saved) {
          setStoredSession({ key: storageKey, value: null });
          return;
        }
        const parsed: unknown = JSON.parse(saved);
        if (!isSavedOverlaySession(parsed)) throw new Error('Saved overlay link data is invalid.');
        setStoredSession({ key: storageKey, value: parsed });
      })
      .catch((error: unknown) => {
        if (active) {
          setStoredSession({ key: storageKey, value: null });
          setErrorState({
            key: storageKey,
            message: error instanceof Error ? error.message : 'Could not restore the overlay link.',
          });
        }
      });

    return () => {
      active = false;
    };
  }, [storageKey]);

  useEffect(() => {
    let active = true;
    if (!brandingStorageKey || !defaultBranding) {
      return () => {
        active = false;
      };
    }

    AsyncStorage.getItem(brandingStorageKey)
      .then((saved) => {
        if (!active) return;
        if (!saved) {
          setStoredBranding({ key: brandingStorageKey, value: defaultBranding });
          return;
        }
        const parsed: unknown = JSON.parse(saved);
        if (!isOverlayBranding(parsed)) throw new Error('Saved overlay graphics are invalid.');
        setStoredBranding({ key: brandingStorageKey, value: parsed });
      })
      .catch((error: unknown) => {
        if (active) {
          setStoredBranding({ key: brandingStorageKey, value: defaultBranding });
          setErrorState({
            key: storageKey,
            message: error instanceof Error ? error.message : 'Could not restore overlay graphics.',
          });
        }
      });

    return () => {
      active = false;
    };
  }, [brandingStorageKey, defaultBranding, storageKey]);

  useEffect(() => {
    if (!brandingStorageKey || storedBranding?.key !== brandingStorageKey) return;
    let active = true;
    const timer = setTimeout(() => {
      AsyncStorage.setItem(brandingStorageKey, JSON.stringify(storedBranding.value))
        .catch((error: unknown) => {
          if (active) {
            setErrorState({
              key: storageKey,
              message: error instanceof Error ? error.message : 'Could not save overlay graphics.',
            });
          }
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [brandingStorageKey, storageKey, storedBranding]);

  useEffect(() => {
    if (!session || !snapshot || !brandingReady) return;
    let active = true;
    const timer = setTimeout(() => {
      publishOverlaySnapshot(session.sessionId, session.writeToken, snapshot)
        .then(() => {
          if (active) {
            setSyncMessage('Score is syncing to your overlay.');
            setErrorState({ key: storageKey, message: '' });
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setErrorState({
              key: storageKey,
              message: error instanceof Error ? error.message : 'Could not update the overlay.',
            });
            setSyncMessage('');
          }
        });
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [session, snapshot, storageKey, brandingReady]);

  const createLink = async () => {
    if (!match || !score || !snapshot || !storageKey || !brandingReady) {
      setErrorState({ key: storageKey, message: 'Start a match before creating a score overlay.' });
      return;
    }
    if (setupError) {
      setErrorState({ key: storageKey, message: setupError });
      return;
    }

    setWorking(true);
    setErrorState({ key: storageKey, message: '' });
    try {
      const created = await createOverlaySession(snapshot);
      const saved = {
        token: created.token,
        sessionId: created.sessionId,
        writeToken: created.writeToken,
        url: created.url,
        expiresAt: created.expiresAt,
      };
      await AsyncStorage.setItem(storageKey, JSON.stringify(saved));
      setStoredSession({ key: storageKey, value: saved });
      setSyncMessage(`Overlay link is ready for ${encoderTarget === 'prism' ? 'PRISM Desktop' : 'OBS Studio'}.`);
    } catch (error) {
      setErrorState({
        key: storageKey,
        message: error instanceof Error ? error.message : 'Could not create the overlay link.',
      });
    } finally {
      setWorking(false);
    }
  };

  const copyLink = async () => {
    if (!session) return;
    try {
      await Clipboard.setStringAsync(session.url);
      setSyncMessage(`Overlay URL copied for ${encoderTarget === 'prism' ? 'PRISM Desktop' : 'OBS Studio'}.`);
      setErrorState({ key: storageKey, message: '' });
    } catch (error) {
      setErrorState({
        key: storageKey,
        message: error instanceof Error ? error.message : 'Could not copy the overlay URL.',
      });
    }
  };

  const shareLink = async () => {
    if (!session) return;
    try {
      await Share.share({ message: `SportsScorer live score overlay: ${session.url}` });
    } catch (error) {
      setErrorState({
        key: storageKey,
        message: error instanceof Error ? error.message : 'Could not share the overlay URL.',
      });
    }
  };

  const disableLink = async () => {
    if (!session || !storageKey || !brandingStorageKey) return;
    setWorking(true);
    setErrorState({ key: storageKey, message: '' });
    try {
      await revokeOverlaySession(session.sessionId, session.writeToken);
      await AsyncStorage.removeItem(storageKey);
      setStoredSession({ key: storageKey, value: null });
      setStoredBranding((current) => {
        if (current?.key !== brandingStorageKey) return current;
        return {
          key: brandingStorageKey,
          value: {
            ...current.value,
            teamALogo: null,
            teamBLogo: null,
            sponsors: current.value.sponsors.map((sponsor) => ({ ...sponsor, assetKey: null })),
          },
        };
      });
      setSyncMessage('Overlay link revoked. The encoder can no longer read this score.');
    } catch (error) {
      setErrorState({
        key: storageKey,
        message: error instanceof Error ? error.message : 'Could not revoke the overlay link.',
      });
    } finally {
      setWorking(false);
    }
  };

  const updateBranding = (value: OverlayBranding) => {
    if (!brandingStorageKey) return;
    setStoredBranding({ key: brandingStorageKey, value });
  };

  const handleUploadAsset = async (assetKey: OverlayAssetKey, base64: string) => {
    if (!session || !brandingStorageKey || !brandingReady) {
      throw new Error('Create an overlay link before uploading logos.');
    }
    await uploadOverlayAsset(session.sessionId, session.writeToken, assetKey, base64);
    const assetVersion = nextOverlayRevision();
    setStoredBranding((current) => {
      if (current?.key !== brandingStorageKey) return current;
      const next = { ...current.value };
      next.assetVersions = {
        ...current.value.assetVersions,
        [assetKey]: assetVersion,
      };
      if (assetKey === 'match-logo') next.matchLogo = assetKey;
      else if (assetKey === 'team-a') next.teamALogo = assetKey;
      else if (assetKey === 'team-b') next.teamBLogo = assetKey;
      else {
        const index = Number(assetKey.slice(-1)) - 1;
        next.sponsors = next.sponsors.map((sponsor, sponsorIndex) =>
          sponsorIndex === index ? { ...sponsor, assetKey } : sponsor,
        );
      }
      return { key: brandingStorageKey, value: next };
    });
  };

  const statusLabel = session
    ? errorMessage ? 'SYNC ISSUE' : 'LINK READY'
    : match ? 'NOT CONNECTED' : 'NO MATCH';

  return (
    <View style={[styles.screen, !isVisible && styles.screenHidden]}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={onClose}
          style={styles.backButton}
        >
          <ArrowLeft size={23} color="#102443" />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>External encoder</Text>
          <Text style={styles.headerSubtitle}>Connect your score to OBS Studio or PRISM Desktop</Text>
        </View>
        <View style={[styles.statusBadge, session && !errorMessage && styles.statusBadgeReady]}>
          <View style={[styles.statusDot, session && !errorMessage && styles.statusDotReady]} />
          <Text style={[styles.statusText, session && !errorMessage && styles.statusTextReady]}>
            {statusLabel}
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: 28 + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.introCard}>
          <View style={styles.introIcon}><Radio size={21} color="#0867E8" /></View>
          <Text style={styles.introTitle}>Use OBS or Prism to go live</Text>
          <Text style={styles.introCopy}>
            SportsScorer sends the live scoreboard to a web overlay. Your encoder captures the video,
            adds this overlay, and streams the finished broadcast to YouTube.
          </Text>
        </View>

        <View style={styles.encoderCard}>
          <Text style={styles.encoderLabel}>CHOOSE YOUR ENCODER</Text>
          <View style={styles.encoderChoices}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: encoderTarget === 'obs' }}
              onPress={() => setEncoderTarget('obs')}
              style={[styles.encoderChoice, encoderTarget === 'obs' && styles.encoderChoiceSelected]}
            >
              <Text style={[styles.encoderChoiceTitle, encoderTarget === 'obs' && styles.encoderChoiceTextSelected]}>
                OBS Studio
              </Text>
              <Text style={styles.encoderChoiceDetail}>Browser Source</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: encoderTarget === 'prism' }}
              onPress={() => setEncoderTarget('prism')}
              style={[styles.encoderChoice, encoderTarget === 'prism' && styles.encoderChoiceSelected]}
            >
              <Text style={[styles.encoderChoiceTitle, encoderTarget === 'prism' && styles.encoderChoiceTextSelected]}>
                PRISM Desktop
              </Text>
              <Text style={styles.encoderChoiceDetail}>Browser Source</Text>
            </Pressable>
          </View>
          <Text style={styles.encoderHint}>
            {encoderTarget === 'prism'
              ? 'Selected: PRISM Desktop. Add the link below as a Browser Source; the same overlay works in both encoders.'
              : 'Selected: OBS Studio. Add the link below as a Browser Source.'}
          </Text>
        </View>

        <View style={styles.scoreCard}>
          <View style={styles.scoreCardTop}>
            <View>
              <Text style={styles.eyebrow}>LIVE SCORE PREVIEW</Text>
              <Text style={styles.matchName}>
                {match ? `${branding?.teamAName || match.teamA} vs ${branding?.teamBName || match.teamB}` : 'No active match'}
              </Text>
            </View>
            <View style={[styles.liveTag, match?.status === 'active' && styles.liveTagOn]}>
              <View style={[styles.liveTagDot, match?.status === 'active' && styles.liveTagDotOn]} />
              <Text style={[styles.liveTagText, match?.status === 'active' && styles.liveTagTextOn]}>
                {match?.status === 'complete' ? 'FINAL' : match ? 'MATCH' : 'OFF'}
              </Text>
            </View>
          </View>
          {match && score ? (
            <>
              <Text style={styles.battingTeam}>
                {match.battingTeam === 'A' ? branding?.teamAName || match.teamA : branding?.teamBName || match.teamB}
              </Text>
              <View style={styles.scoreLine}>
                <Text style={styles.scoreValue}>{score.runs}/{score.wickets}</Text>
                <Text style={styles.oversValue}>{formatOvers(score.legalBalls)} OV</Text>
              </View>
              <View style={styles.scoreDetails}>
                <Text style={styles.detailText}>
                  {score.striker} {score.batterStats[score.striker]?.runs ?? 0}*
                </Text>
                <Text style={styles.detailText}>CRR {currentRunRate}</Text>
              </View>
              {match.target !== undefined ? (
                <Text style={styles.targetText}>
                  Need {Math.max(0, match.target - score.runs)} from{' '}
                  {Math.max(0, match.oversLimit * 6 - score.legalBalls)} balls
                </Text>
              ) : null}
            </>
          ) : (
            <Text style={styles.emptyMatchText}>Start or resume a match to create its overlay.</Text>
          )}
        </View>

        <View style={styles.connectionCard}>
          <View style={styles.connectionHeading}>
            <View style={styles.connectionIcon}><Link2 size={18} color="#0867E8" /></View>
            <View style={styles.connectionCopy}>
              <Text style={styles.connectionTitle}>
                {encoderTarget === 'prism' ? 'PRISM Desktop overlay' : 'OBS Studio overlay'}
              </Text>
              <Text style={styles.connectionSubtitle}>
                {session ? 'Private Browser Source link · expires in seven days' : 'Create one link for this match'}
              </Text>
            </View>
            {session ? <Check size={19} color="#16A36A" /> : null}
          </View>

          {session ? (
            <>
              <View style={styles.urlBox}>
                <Text selectable numberOfLines={2} style={styles.urlText}>{session.url}</Text>
              </View>
              <View style={styles.linkActions}>
                <Pressable accessibilityRole="button" onPress={() => void copyLink()} style={styles.copyButton}>
                  <Copy size={16} color="#FFFFFF" />
                  <Text style={styles.copyButtonText}>Copy URL</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => void shareLink()} style={styles.shareButton}>
                  <Share2 size={16} color="#0867E8" />
                  <Text style={styles.shareButtonText}>Share</Text>
                </Pressable>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={working}
                onPress={() => void disableLink()}
                style={styles.revokeButton}
              >
                <Text style={styles.revokeButtonText}>{working ? 'Please wait…' : 'Revoke overlay link'}</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.connectionBody}>
                The link only exposes this match’s scoreboard. Keep it private; anyone with the URL can
                view the scores until you revoke it.
              </Text>
              <Pressable
                accessibilityRole="button"
                disabled={!match || !storageKey || loadingSession || !brandingReady || working || Boolean(setupError)}
                onPress={() => void createLink()}
                style={[
                  styles.createButton,
                  (!match || !storageKey || loadingSession || !brandingReady || working || Boolean(setupError)) && styles.buttonDisabled,
                ]}
              >
                <Link2 size={17} color="#FFFFFF" />
                <Text style={styles.createButtonText}>
                  {loadingSession ? 'Loading…' : working ? 'Creating link…' : 'Create overlay link'}
                </Text>
              </Pressable>
            </>
          )}
          {setupError && !session ? (
            <View style={styles.setupNotice}>
              <Text style={styles.setupNoticeTitle}>Backend setup needed</Text>
              <Text style={styles.setupNoticeText}>{setupError}</Text>
            </View>
          ) : null}
          {syncMessage ? <Text style={styles.successMessage}>{syncMessage}</Text> : null}
          {errorMessage ? <Text accessibilityRole="alert" style={styles.errorMessage}>{errorMessage}</Text> : null}
        </View>

        {match && branding ? (
          <OverlayGraphicsEditor
            branding={branding}
            ready={brandingReady}
            sessionReady={Boolean(session) && brandingReady}
            onChange={updateBranding}
            onUploadAsset={handleUploadAsset}
          />
        ) : null}

        <ObsRemoteControlPanel />

        <Text style={styles.sectionTitle}>
          Add it to {encoderTarget === 'prism' ? 'PRISM Desktop' : 'OBS Studio'}
        </Text>
        <View style={styles.stepsCard}>
          <Step number="1" title="Copy the overlay URL" detail="Use Copy URL above after creating a link." />
          <Step
            number="2"
            title="Add a Browser Source"
            detail={`In ${encoderTarget === 'prism' ? 'PRISM Desktop' : 'OBS Studio'}, add a Browser Source and paste the URL.`}
          />
          <Step number="3" title="Set the source size" detail="Use 1920 × 1080; keep the page background transparent." />
          <Step number="4" title="Add your camera and go live" detail="Choose YouTube and enter its stream key inside OBS/Prism, not here." />
        </View>

        <View style={styles.noteCard}>
          <ExternalLink size={16} color="#71809A" />
          <Text style={styles.noteText}>
            Remote controls work with OBS or PRISM Desktop when its WebSocket server is enabled.
            PRISM Mobile camera and stream controls remain in the PRISM app.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

function Step({ number, title, detail }: { number: string; title: string; detail: string }) {
  return (
    <View style={styles.stepRow}>
      <View style={styles.stepNumber}><Text style={styles.stepNumberText}>{number}</Text></View>
      <View style={styles.stepCopy}>
        <Text style={styles.stepTitle}>{title}</Text>
        <Text style={styles.stepDetail}>{detail}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F3F6FB' },
  screenHidden: { display: 'none' },
  header: {
    minHeight: 78,
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderColor: '#E5EBF4',
  },
  backButton: { width: 38, height: 40, justifyContent: 'center' },
  headerCopy: { flex: 1, paddingLeft: 4 },
  headerTitle: { color: '#102443', fontSize: 17, fontWeight: '900' },
  headerSubtitle: { color: '#71809A', fontSize: 10, marginTop: 3 },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: '#D8E0EC',
    borderRadius: 14,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  statusBadgeReady: { borderColor: '#B9E8D0', backgroundColor: '#F0FBF5' },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#98A4B7' },
  statusDotReady: { backgroundColor: '#16A36A' },
  statusText: { color: '#7B8799', fontSize: 8, fontWeight: '900' },
  statusTextReady: { color: '#168353' },
  content: { paddingHorizontal: 16, paddingTop: 16 },
  introCard: { backgroundColor: '#EAF2FF', borderRadius: 17, padding: 16, marginBottom: 12 },
  introIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  introTitle: { color: '#102443', fontSize: 16, fontWeight: '900' },
  introCopy: { color: '#60718A', fontSize: 12, lineHeight: 18, marginTop: 6 },
  encoderCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E1E8F2',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
  },
  encoderLabel: { color: '#71809A', fontSize: 9, fontWeight: '900', letterSpacing: 0.8, marginBottom: 8 },
  encoderChoices: { flexDirection: 'row', gap: 8 },
  encoderChoice: {
    flex: 1,
    minHeight: 54,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E1E8F2',
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  encoderChoiceSelected: { borderColor: '#0867E8', backgroundColor: '#EDF4FF' },
  encoderChoiceTitle: { color: '#203654', fontSize: 11, fontWeight: '900' },
  encoderChoiceTextSelected: { color: '#0867E8' },
  encoderChoiceDetail: { color: '#71809A', fontSize: 9, marginTop: 3 },
  encoderHint: { color: '#71809A', fontSize: 9, lineHeight: 14, marginTop: 8 },
  scoreCard: {
    borderRadius: 17,
    backgroundColor: '#102443',
    padding: 16,
    marginBottom: 12,
  },
  scoreCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  eyebrow: { color: '#8EA2BE', fontSize: 9, fontWeight: '900', letterSpacing: 1.1 },
  matchName: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', marginTop: 5 },
  liveTag: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingTop: 2 },
  liveTagOn: {},
  liveTagDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#8EA2BE' },
  liveTagDotOn: { backgroundColor: '#F14C58' },
  liveTagText: { color: '#A8B6C9', fontSize: 9, fontWeight: '900' },
  liveTagTextOn: { color: '#FF8B92' },
  battingTeam: { color: '#B7C7DB', fontSize: 11, marginTop: 18 },
  scoreLine: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 2 },
  scoreValue: { color: '#FFFFFF', fontSize: 36, fontWeight: '900', letterSpacing: -1 },
  oversValue: { color: '#B7C7DB', fontSize: 12, fontWeight: '800' },
  scoreDetails: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderColor: '#2C405E', paddingTop: 10, marginTop: 8 },
  detailText: { color: '#D8E4F2', fontSize: 11, fontWeight: '700' },
  targetText: { color: '#9DB2CC', fontSize: 10, marginTop: 8 },
  emptyMatchText: { color: '#B7C7DB', fontSize: 12, marginTop: 18, marginBottom: 4 },
  connectionCard: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E8F2', borderRadius: 17, padding: 15 },
  connectionHeading: { flexDirection: 'row', alignItems: 'center' },
  connectionIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#EDF4FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  connectionCopy: { flex: 1 },
  connectionTitle: { color: '#102443', fontSize: 13, fontWeight: '900' },
  connectionSubtitle: { color: '#71809A', fontSize: 10, marginTop: 3 },
  connectionBody: { color: '#71809A', fontSize: 11, lineHeight: 17, marginTop: 13 },
  createButton: {
    height: 46,
    borderRadius: 12,
    backgroundColor: '#0867E8',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14,
  },
  buttonDisabled: { opacity: 0.45 },
  createButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  urlBox: { backgroundColor: '#F4F7FB', borderRadius: 11, padding: 11, marginTop: 13 },
  urlText: { color: '#374A65', fontSize: 10, lineHeight: 15 },
  linkActions: { flexDirection: 'row', gap: 9, marginTop: 10 },
  copyButton: {
    flex: 1,
    height: 42,
    borderRadius: 11,
    backgroundColor: '#0867E8',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  copyButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  shareButton: {
    width: 100,
    height: 42,
    borderRadius: 11,
    backgroundColor: '#EDF4FF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  shareButtonText: { color: '#0867E8', fontSize: 11, fontWeight: '900' },
  revokeButton: { alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 10, marginTop: 4 },
  revokeButtonText: { color: '#C34C55', fontSize: 10, fontWeight: '800' },
  setupNotice: { backgroundColor: '#FFF8E8', borderRadius: 11, padding: 11, marginTop: 12 },
  setupNoticeTitle: { color: '#845B0A', fontSize: 11, fontWeight: '900' },
  setupNoticeText: { color: '#866F43', fontSize: 10, lineHeight: 15, marginTop: 4 },
  successMessage: { color: '#168353', fontSize: 10, lineHeight: 15, marginTop: 10 },
  errorMessage: { color: '#C03440', fontSize: 10, lineHeight: 15, marginTop: 10 },
  sectionTitle: { color: '#102443', fontSize: 14, fontWeight: '900', marginTop: 20, marginBottom: 9 },
  stepsCard: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E8F2', borderRadius: 16, paddingHorizontal: 13 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 13, borderBottomWidth: 1, borderColor: '#EEF2F7' },
  stepNumber: { width: 25, height: 25, borderRadius: 13, backgroundColor: '#EDF4FF', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  stepNumberText: { color: '#0867E8', fontSize: 11, fontWeight: '900' },
  stepCopy: { flex: 1 },
  stepTitle: { color: '#203654', fontSize: 11, fontWeight: '900' },
  stepDetail: { color: '#71809A', fontSize: 10, lineHeight: 15, marginTop: 3 },
  noteCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 2, marginTop: 14 },
  noteText: { flex: 1, color: '#71809A', fontSize: 10, lineHeight: 15 },
});
