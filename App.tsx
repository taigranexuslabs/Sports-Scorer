import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import React, { ReactNode, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  Check,
  ChevronRight,
  CircleCheck,
  House,
  Info,
  Minus,
  Plus,
  Radio,
  RefreshCw,
  Settings,
  Share2,
  ShieldAlert,
  Sparkles,
  Undo2,
  X,
  Pause,
} from 'lucide-react-native';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BroadcastControlScreen } from './src/screens/BroadcastControlScreen';
import { AppLogo } from './src/components/AppLogo';
import {
  Delivery,
  deriveInnings,
  ExtraKind,
  formatDelivery,
  formatOvers,
  getBattingTeam,
  Match,
} from './score-engine';

const BLUE = '#0867E8';
const NAVY = '#102443';
const MUTED = '#71809A';
const LINE = '#E5EBF4';
const STORAGE_KEY = 'sports-scorer-local-match-v1';
const SETTINGS_STORAGE_KEY = 'sports-scorer-settings-v1';
let deliveryIdSequence = 0;
let matchIdSequence = 0;

function createDeliveryId(existingIds: ReadonlySet<string> = new Set()): string {
  let id: string;
  do {
    deliveryIdSequence += 1;
    id = `delivery-${Date.now().toString(36)}-${deliveryIdSequence}`;
  } while (existingIds.has(id));
  return id;
}

function ensureUniqueDeliveryIds(events: Delivery[]): Delivery[] {
  const seenIds = new Set<string>();
  return events.map((event) => {
    if (event.id && !seenIds.has(event.id)) {
      seenIds.add(event.id);
      return event;
    }

    const id = createDeliveryId(seenIds);
    seenIds.add(id);
    return { ...event, id };
  });
}

function createLocalMatchId(): string {
  matchIdSequence += 1;
  return `match-${Date.now().toString(36)}-${matchIdSequence.toString(36)}`;
}

type Screen = 'home' | 'setup' | 'scoring' | 'broadcast';
type Sheet = 'wicket' | 'extras' | 'bowler' | 'share' | 'sync' | null;
type Dismissal = 'Caught' | 'Bowled' | 'LBW' | 'Run out' | 'Stumped' | 'Hit wicket' | 'Retired out';
type MainTab = 'home' | 'matches' | 'analytics' | 'settings';
type MatchFormat = NonNullable<Match['matchFormat']>;
type ResultText = { title: string; detail: string } | null;
const MATCH_FORMATS: { id: MatchFormat; label: string; overs: number }[] = [
  { id: 'T10', label: 'T10', overs: 10 },
  { id: 'T20', label: 'T20', overs: 20 },
  { id: 'ODI', label: 'ODI', overs: 50 },
];
const DISMISSALS: Dismissal[] = ['Caught', 'Bowled', 'LBW', 'Run out', 'Stumped', 'Hit wicket', 'Retired out'];
const EXTRAS: { kind: ExtraKind; code: string }[] = [
  { kind: 'Wide', code: 'Wd' },
  { kind: 'No ball', code: 'Nb' },
  { kind: 'Bye', code: 'B' },
  { kind: 'Leg bye', code: 'Lb' },
  { kind: 'Overthrow', code: 'Ovr' },
  { kind: 'Penalty', code: 'P' },
];

function BottomNavigation({
  activeTab,
  bottomInset,
  onNavigate,
}: {
  activeTab: MainTab | null;
  bottomInset: number;
  onNavigate: (screen: MainTab) => void;
}) {
  const tabs: { screen: MainTab; label: string; Icon: typeof House }[] = [
    { screen: 'home', label: 'Home', Icon: House },
    { screen: 'matches', label: 'Matches', Icon: CalendarDays },
    { screen: 'analytics', label: 'Analytics', Icon: ChartNoAxesColumnIncreasing },
    { screen: 'settings', label: 'Settings', Icon: Settings },
  ];

  return (
    <View style={[styles.bottomNavigation, { paddingBottom: bottomInset }]}>
      {tabs.map((tab) => {
        const selected = activeTab === tab.screen;
        const Icon = tab.Icon;
        return (
          <Pressable
            key={tab.screen}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={tab.label}
            onPress={() => onNavigate(tab.screen)}
            style={styles.bottomNavigationTab}
          >
            <Icon size={21} color={selected ? BLUE : '#8996A9'} strokeWidth={selected ? 2.2 : 1.8} />
            <Text style={[styles.bottomNavigationLabel, selected && styles.bottomNavigationLabelSelected]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function isMatch(value: unknown): value is Match {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<Match>;
  return (
    (candidate.localId === undefined || typeof candidate.localId === 'string') &&
    typeof candidate.teamA === 'string' &&
    typeof candidate.teamB === 'string' &&
    Array.isArray(candidate.events) &&
    typeof candidate.oversLimit === 'number' &&
    (candidate.venue === undefined || typeof candidate.venue === 'string') &&
    (candidate.matchDate === undefined || typeof candidate.matchDate === 'string') &&
    (candidate.teamAPlayers === undefined || (Array.isArray(candidate.teamAPlayers) && candidate.teamAPlayers.every((player) => typeof player === 'string'))) &&
    (candidate.teamBPlayers === undefined || (Array.isArray(candidate.teamBPlayers) && candidate.teamBPlayers.every((player) => typeof player === 'string'))) &&
    (candidate.matchFormat === undefined || ['T10', 'T20', 'ODI', 'Custom'].includes(candidate.matchFormat)) &&
    (candidate.tossWinner === undefined || candidate.tossWinner === 'A' || candidate.tossWinner === 'B') &&
    (candidate.tossDecision === undefined || candidate.tossDecision === 'bat' || candidate.tossDecision === 'bowl') &&
    (candidate.status === 'active' || candidate.status === 'innings-break' || candidate.status === 'complete')
  );
}

function parsePlayerList(value: string): string[] {
  const seen = new Set<string>();
  return value
    .split(/[,\n]/)
    .map((name) => name.trim())
    .filter((name) => {
      const key = name.toLowerCase();
      if (!name || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  multiline = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'numeric';
  multiline?: boolean;
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#A0AABD"
        keyboardType={keyboardType ?? 'default'}
        multiline={multiline}
        numberOfLines={multiline ? 3 : 1}
        textAlignVertical={multiline ? 'top' : 'center'}
        style={[styles.input, multiline && styles.multilineInput]}
        autoCapitalize="words"
      />
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  disabled?: boolean;
  style?: object;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.actionButton,
        variant === 'primary' && styles.primaryButton,
        variant === 'secondary' && styles.secondaryButton,
        variant === 'quiet' && styles.quietButton,
        variant === 'danger' && styles.dangerButton,
        disabled && styles.disabledButton,
        style,
      ]}
    >
      <Text
        style={[
          styles.actionButtonText,
          variant === 'secondary' && styles.secondaryButtonText,
          variant === 'quiet' && styles.quietButtonText,
          variant === 'danger' && styles.dangerButtonText,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function SheetFrame({
  visible,
  title,
  subtitle,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalBackdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.modalDismissArea} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeading}>
            <View>
              <Text style={styles.sheetTitle}>{title}</Text>
              {subtitle ? <Text style={styles.sheetSubtitle}>{subtitle}</Text> : null}
            </View>
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.closeButton}>
              <X size={19} color="#60718A" />
            </Pressable>
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function ScorerApp() {
  const insets = useSafeAreaInsets();
  const [screen, setScreen] = useState<Screen>('home');
  const [selectedTab, setSelectedTab] = useState<MainTab>('home');
  const [match, setMatch] = useState<Match | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [hydrated, setHydrated] = useState(false);
  const [storageMessage, setStorageMessage] = useState('');
  const [teamA, setTeamA] = useState('Kalinga Warriors');
  const [teamB, setTeamB] = useState('Everest Blasters');
  const [teamAPlayers, setTeamAPlayers] = useState('');
  const [teamBPlayers, setTeamBPlayers] = useState('');
  const [tossWinner, setTossWinner] = useState<'A' | 'B'>('A');
  const [tossDecision, setTossDecision] = useState<'bat' | 'bowl'>('bat');
  const [tournament, setTournament] = useState('Nepal Premier League');
  const [venue, setVenue] = useState('');
  const [matchDate, setMatchDate] = useState('');
  const [matchFormat, setMatchFormat] = useState<MatchFormat>('T20');
  const [overs, setOvers] = useState('20');
  const [opener, setOpener] = useState('R. Sharma');
  const [partner, setPartner] = useState('S. Thapa');
  const [openingBowler, setOpeningBowler] = useState('M. Singh');
  const [dismissal, setDismissal] = useState<Dismissal>('Caught');
  const [dismissedPlayer, setDismissedPlayer] = useState('');
  const [nextBatter, setNextBatter] = useState('');
  const [extraKind, setExtraKind] = useState<ExtraKind>('Wide');
  const [extraRuns, setExtraRuns] = useState(0);
  const [nextBowler, setNextBowler] = useState('');
  const [secondBatter, setSecondBatter] = useState('A. Kumar');
  const [secondPartner, setSecondPartner] = useState('P. Khadka');
  const [secondBowler, setSecondBowler] = useState('M. Singh');
  const [settingsHydrated, setSettingsHydrated] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [soundsEnabled, setSoundsEnabled] = useState(true);
  const [keepScreenAwake, setKeepScreenAwake] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<Match | null>(null);
  const [fielder, setFielder] = useState('');
  const [runTapLocked, setRunTapLocked] = useState(false);

  const score = useMemo(() => (match ? deriveInnings(match) : null), [match]);
  const matchResult = useMemo<ResultText>(() => {
    if (!match || match.status !== 'complete' || !score) return null;
    if (match.innings === 2 && match.target !== undefined) {
      if (score.runs >= match.target) {
        const wicketsRemaining = 10 - score.wickets;
        return {
          title: `${getBattingTeam(match)} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`,
          detail: `${getBattingTeam(match)} completed the chase.`,
        };
      }
      if (match.inningsOneScore !== undefined) {
        const margin = match.inningsOneScore - score.runs;
        if (margin === 0) return { title: 'Match tied', detail: 'Both teams finished level.' };
        return {
          title: `${match.battingTeam === 'A' ? match.teamB : match.teamA} won by ${margin} run${margin === 1 ? '' : 's'}`,
          detail: 'The first innings score could not be matched.',
        };
      }
    }
    return { title: 'Match complete', detail: 'Confirm the final result before publishing.' };
  }, [match, score]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (!active || !saved) return;
        const parsed: unknown = JSON.parse(saved);
        if (!isMatch(parsed)) throw new Error('Saved match data is not valid.');
        const restored = parsed;
        restored.events = ensureUniqueDeliveryIds(restored.events);
        if (!restored.localId) restored.localId = createLocalMatchId();
        setMatch(restored);
      })
      .catch((error: unknown) => {
        if (active) {
          setStorageMessage(
            `Could not restore the saved match: ${error instanceof Error ? error.message : 'storage error'}`,
          );
        }
      })
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const operation = match
      ? AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(match))
      : AsyncStorage.removeItem(STORAGE_KEY);
    operation
      .then(() => {
        if (match) setStorageMessage('');
      })
      .catch((error: unknown) => {
        setStorageMessage(
          `Could not save this match: ${error instanceof Error ? error.message : 'storage error'}`,
        );
      });
  }, [hydrated, match]);

  useEffect(() => {
    AsyncStorage.getItem(SETTINGS_STORAGE_KEY)
      .then((saved) => {
        if (!saved) return;
        const parsed = JSON.parse(saved) as {
          notificationsEnabled?: boolean;
          soundsEnabled?: boolean;
          keepScreenAwake?: boolean;
        };
        setNotificationsEnabled(parsed.notificationsEnabled ?? true);
        setSoundsEnabled(parsed.soundsEnabled ?? true);
        setKeepScreenAwake(parsed.keepScreenAwake ?? false);
      })
      .catch(() => undefined)
      .finally(() => setSettingsHydrated(true));
  }, []);

  useEffect(() => {
    if (!settingsHydrated) return;
    AsyncStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ notificationsEnabled, soundsEnabled, keepScreenAwake }),
    ).catch(() => undefined);
  }, [keepScreenAwake, notificationsEnabled, settingsHydrated, soundsEnabled]);

  const pushDelivery = (delivery: Delivery) => {
    if (!match || match.status !== 'active') return;
    const updated = { ...match, events: [...match.events, delivery] };
    const updatedScore = deriveInnings(updated);
    const reachedEndOfOver =
      delivery.legal &&
      updatedScore.legalBalls > 0 &&
      updatedScore.legalBalls % 6 === 0 &&
      score?.legalBalls !== undefined &&
      score.legalBalls % 6 !== 0;
    if (updatedScore.wickets >= 10 || updatedScore.legalBalls >= updated.oversLimit * 6) {
      updated.status = updated.innings === 1 ? 'innings-break' : 'complete';
    }
    if (updated.innings === 2 && updated.target !== undefined && updatedScore.runs >= updated.target) {
      updated.status = 'complete';
    }
    setUndoSnapshot(null);
    setMatch(updated);
    if (reachedEndOfOver && updated.status === 'active') {
      setNextBowler('');
      setSheet('bowler');
    }
  };

  const startMatch = () => {
    const limit = Number(overs);
    if (!teamA.trim() || !teamB.trim() || teamA.trim() === teamB.trim()) {
      Alert.alert('Check your teams', 'Enter two different team names before starting.');
      return;
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      Alert.alert('Check the overs', 'Choose a whole number between 1 and 50 overs.');
      return;
    }
    if (!opener.trim() || !partner.trim() || !openingBowler.trim()) {
      Alert.alert('Player names needed', 'Enter both opening batters and the opening bowler.');
      return;
    }
    setMatch({
      localId: createLocalMatchId(),
      tournament: tournament.trim() || 'Friendly match',
      venue: venue.trim(),
      matchDate: matchDate.trim(),
      matchFormat,
      teamA: teamA.trim(),
      teamB: teamB.trim(),
      teamAPlayers: parsePlayerList(teamAPlayers),
      teamBPlayers: parsePlayerList(teamBPlayers),
      battingTeam: tossDecision === 'bat' ? tossWinner : tossWinner === 'A' ? 'B' : 'A',
      tossWinner,
      tossDecision,
      oversLimit: limit,
      innings: 1,
      openingBatter: opener.trim(),
      openingPartner: partner.trim(),
      openingBowler: openingBowler.trim(),
      bowler: openingBowler.trim(),
      events: [],
      status: 'active',
    });
    setSheet(null);
    setScreen('scoring');
  };

  const startQuickMatch = () => {
    const quickTeamA = teamA.trim() || 'Team A';
    const quickTeamB = teamB.trim() || 'Team B';
    setMatch({
      localId: createLocalMatchId(),
      tournament: 'Quick Match',
      matchFormat: 'T10',
      teamA: quickTeamA,
      teamB: quickTeamB,
      battingTeam: 'A',
      tossWinner: 'A',
      tossDecision: 'bat',
      oversLimit: 10,
      innings: 1,
      openingBatter: 'Batter 1',
      openingPartner: 'Batter 2',
      openingBowler: 'Bowler 1',
      bowler: 'Bowler 1',
      events: [],
      status: 'active',
    });
    setUndoSnapshot(null);
    setScreen('scoring');
  };

  const setOversAndFormat = (value: string) => {
    setOvers(value);
    setMatchFormat('Custom');
  };

  const adjustOvers = (amount: number) => {
    const current = Number.parseInt(overs, 10);
    setOversAndFormat(String(Math.max(1, Math.min(50, (Number.isFinite(current) ? current : 1) + amount))));
  };

  const selectFormat = (format: (typeof MATCH_FORMATS)[number]) => {
    setMatchFormat(format.id);
    setOvers(String(format.overs));
  };

  const addRuns = (runs: number) => {
    if (!match || !score || runTapLocked) return;
    setRunTapLocked(true);
    setTimeout(() => setRunTapLocked(false), 250);
    pushDelivery({
      id: createDeliveryId(new Set(match.events.map((event) => event.id))),
      batter: score.striker,
      bowler: match.bowler,
      totalRuns: runs,
      batterRuns: runs,
      legal: true,
      label: 'Runs',
    });
  };

  const addWicket = () => {
    if (!match || !score || !nextBatter.trim()) {
      Alert.alert('Next batter needed', 'Enter the name of the incoming batter to record the wicket.');
      return;
    }
    pushDelivery({
      id: createDeliveryId(new Set(match.events.map((event) => event.id))),
      batter: score.striker,
      bowler: match.bowler,
      totalRuns: 0,
      batterRuns: 0,
      legal: true,
      label: dismissal,
      dismissed: dismissedPlayer || score.striker,
      replacement: nextBatter.trim(),
      fielder: fielder.trim() || undefined,
    });
    setSheet(null);
    setNextBatter('');
    setFielder('');
  };

  const addExtra = () => {
    if (!match || !score) return;
    const config = EXTRAS.find((item) => item.kind === extraKind);
    if (!config) return;
    const isPenalty = extraKind === 'Penalty';
    const isWide = extraKind === 'Wide';
    const isNoBall = extraKind === 'No ball';
    const batterRuns = isNoBall || extraKind === 'Overthrow' ? extraRuns : 0;
    const totalRuns = isPenalty ? 5 : extraRuns + (isWide || isNoBall ? 1 : 0);
    pushDelivery({
      id: createDeliveryId(new Set(match.events.map((event) => event.id))),
      batter: score.striker,
      bowler: match.bowler,
      totalRuns,
      batterRuns,
      legal: !isWide && !isNoBall && !isPenalty,
      label: config.code,
    });
    setSheet(null);
    setExtraRuns(0);
  };

  const undoLastDelivery = () => {
    if (!match || match.events.length === 0) {
      Alert.alert('Nothing to undo', 'There are no deliveries recorded in this innings yet.');
      return;
    }
    setUndoSnapshot(match);
    setMatch({ ...match, events: match.events.slice(0, -1), status: 'active' });
  };

  const redoLastDelivery = () => {
    if (!undoSnapshot) return;
    setMatch(undoSnapshot);
    setUndoSnapshot(null);
  };

  const endInnings = () => {
    if (!match) return;
    Alert.alert(
      'End this innings?',
      'The innings will close and the next scoring setup will open.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'End innings',
          style: 'destructive',
          onPress: () => {
            setUndoSnapshot(match);
            setMatch({
              ...match,
              inningsOneScore: match.innings === 1 ? score?.runs ?? 0 : match.inningsOneScore,
              status: match.innings === 1 ? 'innings-break' : 'complete',
            });
          },
        },
      ],
    );
  };

  const continueInnings = () => {
    if (!match || match.innings !== 1 || !score) return;
    setUndoSnapshot(null);
    setMatch({
      ...match,
      battingTeam: match.battingTeam === 'A' ? 'B' : 'A',
      innings: 2,
      target: score.runs + 1,
      inningsOneScore: score.runs,
      openingBatter: secondBatter.trim() || 'A. Kumar',
      openingPartner: secondPartner.trim() || 'P. Khadka',
      openingBowler: secondBowler.trim() || 'M. Singh',
      bowler: secondBowler.trim() || 'M. Singh',
      events: [],
      status: 'active',
    });
  };

  const shareScore = async () => {
    if (!match || !score) {
      Alert.alert('No score to share', 'Create a match and score a few deliveries first.');
      return;
    }
    try {
      await Share.share({
        message: `${getBattingTeam(match)} ${score.runs}/${score.wickets} (${formatOvers(score.legalBalls)} Ov) — ${match.teamA} vs ${match.teamB}. Local demo score from SportsScorer.`,
      });
    } catch (error) {
      Alert.alert('Could not share', error instanceof Error ? error.message : 'The share sheet was unavailable.');
    }
  };

  const selectExtra = (kind: ExtraKind) => {
    setExtraKind(kind);
    setExtraRuns(0);
  };

  const recentBalls = match ? match.events.slice(-6) : [];
  const battingSquad = match?.battingTeam === 'A' ? match.teamAPlayers ?? [] : match?.teamBPlayers ?? [];
  const availableBatters = score
    ? battingSquad.filter((player) =>
        player !== score.striker &&
        player !== score.nonStriker &&
        !score.batterStats[player],
      )
    : [];
  const activeTab: MainTab | null =
    sheet === 'sync'
      ? 'settings'
      : screen === 'scoring'
        ? 'analytics'
        : screen === 'broadcast'
          ? null
          : selectedTab;

  return (
    <View style={styles.root}>
      <StatusBar style={screen === 'scoring' && match?.status === 'active' ? 'light' : 'dark'} />
      <BroadcastControlScreen
        isVisible={screen === 'broadcast'}
        match={match}
        score={score}
        onClose={() => setScreen(match ? 'scoring' : 'home')}
      />
      {screen === 'home' && selectedTab === 'settings' ? (
        <ScrollView
          contentContainerStyle={[styles.settingsScroll, { paddingTop: insets.top + 10, paddingBottom: 34 + insets.bottom }]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.settingsHeader}>
            <View>
              <Text style={styles.eyebrow}>APP & ACCOUNT</Text>
              <Text style={styles.settingsTitle}>Settings</Text>
            </View>
            <View style={styles.settingsAvatar}><AppLogo size={42} /></View>
          </View>

          <View style={styles.settingsProfileCard}>
            <View style={styles.settingsProfileIcon}><Settings size={21} color={BLUE} /></View>
            <View style={styles.settingsProfileCopy}>
              <Text style={styles.settingsProfileName}>Scorer account</Text>
              <Text style={styles.settingsProfileMeta}>Local device profile</Text>
            </View>
            <ChevronRight size={18} color="#A1ACBC" />
          </View>

          <Text style={styles.settingsSectionTitle}>Preferences</Text>
          <View style={styles.settingsCard}>
            <View style={styles.settingsRow}>
              <View style={styles.settingsRowCopy}>
                <Text style={styles.settingsRowTitle}>Notifications</Text>
                <Text style={styles.settingsRowMeta}>Match and sync updates</Text>
              </View>
              <Switch
                value={notificationsEnabled}
                onValueChange={setNotificationsEnabled}
                trackColor={{ false: '#CDD5E1', true: '#83B5F3' }}
                thumbColor={notificationsEnabled ? BLUE : '#F7F9FC'}
              />
            </View>
            <View style={styles.settingsDivider} />
            <View style={styles.settingsRow}>
              <View style={styles.settingsRowCopy}>
                <Text style={styles.settingsRowTitle}>Delivery sounds</Text>
                <Text style={styles.settingsRowMeta}>Use confirmation sounds while scoring</Text>
              </View>
              <Switch
                value={soundsEnabled}
                onValueChange={setSoundsEnabled}
                trackColor={{ false: '#CDD5E1', true: '#83B5F3' }}
                thumbColor={soundsEnabled ? BLUE : '#F7F9FC'}
              />
            </View>
            <View style={styles.settingsDivider} />
            <View style={styles.settingsRow}>
              <View style={styles.settingsRowCopy}>
                <Text style={styles.settingsRowTitle}>Keep screen awake</Text>
                <Text style={styles.settingsRowMeta}>Useful during live scoring</Text>
              </View>
              <Switch
                value={keepScreenAwake}
                onValueChange={setKeepScreenAwake}
                trackColor={{ false: '#CDD5E1', true: '#83B5F3' }}
                thumbColor={keepScreenAwake ? BLUE : '#F7F9FC'}
              />
            </View>
          </View>

          <Text style={styles.settingsSectionTitle}>Data & broadcast</Text>
          <View style={styles.settingsCard}>
            <Pressable accessibilityRole="button" style={styles.settingsLinkRow} onPress={() => setSheet('sync')}>
              <View style={styles.settingsLinkIcon}><RefreshCw size={18} color={BLUE} /></View>
              <View style={styles.settingsRowCopy}>
                <Text style={styles.settingsRowTitle}>Sync status</Text>
                <Text style={styles.settingsRowMeta}>Saved locally on this device</Text>
              </View>
              <ChevronRight size={18} color="#A1ACBC" />
            </Pressable>
            <View style={styles.settingsDivider} />
            <Pressable accessibilityRole="button" style={styles.settingsLinkRow} onPress={() => setScreen('broadcast')}>
              <View style={styles.settingsLinkIcon}><Radio size={18} color={BLUE} /></View>
              <View style={styles.settingsRowCopy}>
                <Text style={styles.settingsRowTitle}>Broadcast setup</Text>
                <Text style={styles.settingsRowMeta}>Overlays and live stream options</Text>
              </View>
              <ChevronRight size={18} color="#A1ACBC" />
            </Pressable>
          </View>

          <Text style={styles.settingsSectionTitle}>About</Text>
          <View style={styles.settingsCard}>
            <Pressable
              accessibilityRole="button"
              style={styles.settingsLinkRow}
              onPress={() => Alert.alert('SportsScorer', 'Version 1.0.0\nLocal cricket scoring prototype')}
            >
              <View style={styles.settingsLinkIcon}><Info size={18} color={BLUE} /></View>
              <View style={styles.settingsRowCopy}>
                <Text style={styles.settingsRowTitle}>About this app</Text>
                <Text style={styles.settingsRowMeta}>Version 1.0.0</Text>
              </View>
              <ChevronRight size={18} color="#A1ACBC" />
            </Pressable>
            <View style={styles.settingsDivider} />
            <Pressable
              accessibilityRole="button"
              style={styles.settingsLinkRow}
              onPress={() => Alert.alert(
                'Clear local match?',
                'This removes the saved match and all score events from this device.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Clear',
                    style: 'destructive',
                    onPress: () => {
                      setMatch(null);
                      setStorageMessage('');
                    },
                  },
                ],
              )}
            >
              <View style={[styles.settingsLinkIcon, styles.settingsDangerIcon]}><X size={18} color="#C94A4A" /></View>
              <View style={styles.settingsRowCopy}>
                <Text style={[styles.settingsRowTitle, styles.settingsDangerText]}>Clear saved match</Text>
                <Text style={styles.settingsRowMeta}>Remove all local match data</Text>
              </View>
              <ChevronRight size={18} color="#A1ACBC" />
            </Pressable>
          </View>

          <Text style={styles.settingsFooter}>SCORE. STREAM. GROW.</Text>
        </ScrollView>
      ) : null}
      {screen === 'home' && selectedTab !== 'settings' ? (
        <ScrollView contentContainerStyle={[styles.homeScroll, { paddingTop: insets.top + 10, paddingBottom: 34 + insets.bottom }]} showsVerticalScrollIndicator={false}>
          <View style={styles.topHeader}>
            <View style={styles.brandLockup}>
              <View style={styles.brandMark}><AppLogo size={34} /></View>
              <Text style={styles.brandWord}>Sports<Text style={styles.brandAccent}>Scorer</Text></Text>
            </View>
            <Pressable accessibilityRole="button" style={styles.headerIcon} onPress={() => setSheet('sync')}>
              <RefreshCw size={18} color={BLUE} />
            </Pressable>
          </View>
          <View style={styles.welcomeBlock}>
            <Text style={styles.eyebrow}>YOUR CRICKET, LIVE</Text>
            <Text style={styles.pageTitle}>Good day, scorer</Text>
            <Text style={styles.pageSubtitle}>Set up a match and keep every ball in play.</Text>
          </View>

          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>My Matches</Text>
            <Text style={styles.smallLink}>LOCAL DEMO</Text>
          </View>
          {match ? (
            <Pressable style={styles.matchCard} onPress={() => setScreen('scoring')}>
              <View style={styles.matchCardTop}>
                <View style={styles.liveTag}><View style={styles.liveDot} /><Text style={styles.liveTagText}>{match.status === 'active' ? 'IN PROGRESS' : match.status === 'complete' ? 'COMPLETE' : 'INNINGS BREAK'}</Text></View>
                <ChevronRight size={20} color="#9CA9BA" />
              </View>
              <Text style={styles.matchTeams}>{match.teamA}{'\n'}<Text style={styles.vsText}>vs</Text> {match.teamB}</Text>
              <View style={styles.matchCardBottom}>
                <Text style={styles.matchScore}>{score?.runs ?? 0}/{score?.wickets ?? 0}</Text>
                <Text style={styles.matchOvers}>({formatOvers(score?.legalBalls ?? 0)} Ov)</Text>
                {match.target ? <Text style={styles.targetText}>Target {match.target}</Text> : null}
              </View>
            </Pressable>
          ) : (
            <View style={styles.emptyMatchCard}>
              <View style={styles.emptyBall}><Sparkles size={23} color={BLUE} /></View>
              <Text style={styles.emptyTitle}>Ready for the first ball?</Text>
              <Text style={styles.emptyCopy}>Your live match and scorecard will show up here.</Text>
            </View>
          )}

          <ActionButton
            label={match ? 'Continue Scoring' : 'Create New Match'}
            onPress={() => {
              if (match) setScreen('scoring');
              else setScreen('setup');
            }}
            style={styles.homePrimaryAction}
          />
          {!match ? (
            <ActionButton label="Quick Match" onPress={startQuickMatch} variant="secondary" style={styles.homeSecondaryAction} />
          ) : null}
          {match ? (
            <ActionButton label="Create New Match" onPress={() => setScreen('setup')} variant="secondary" style={styles.homeSecondaryAction} />
          ) : null}

          <Text style={[styles.sectionTitle, styles.quickTitle]}>Quick Actions</Text>
          <View style={styles.quickActions}>
            <Pressable style={styles.quickCard} onPress={() => setScreen('setup')}>
            <Plus size={22} color={BLUE} /><Text style={styles.quickLabel}>New match</Text>
            </Pressable>
            <Pressable style={styles.quickCard} onPress={() => setScreen('broadcast')}>
            <Radio size={22} color={BLUE} /><Text style={styles.quickLabel}>Broadcast</Text>
            </Pressable>
            <Pressable style={styles.quickCard} onPress={() => setSheet('share')}>
            <Share2 size={22} color={BLUE} /><Text style={styles.quickLabel}>Share score</Text>
            </Pressable>
            <Pressable style={styles.quickCard} onPress={() => setSheet('sync')}>
            <RefreshCw size={22} color={BLUE} /><Text style={styles.quickLabel}>Sync status</Text>
            </Pressable>
          </View>
          <View style={styles.localNotice}>
            <Info size={17} color="#7C9ED7" />
            <Text style={styles.localNoticeText}>Scores are saved on this device. Live broadcast links and cloud sync need a backend.</Text>
          </View>
          {storageMessage ? <Text style={styles.errorText}>{storageMessage}</Text> : null}
          <Text style={styles.footerLine}>SCORE. STREAM. GROW.</Text>
        </ScrollView>
      ) : null}

      {screen === 'setup' ? (
        <View style={styles.screen}>
          <View style={[styles.lightHeader, { paddingTop: insets.top + 10 }]}>
            <Pressable accessibilityRole="button" onPress={() => setScreen('home')} style={styles.backButton}>
              <ArrowLeft size={23} color={NAVY} />
            </Pressable>
            <View style={styles.lightHeaderCopy}>
              <Text style={styles.headerTitle}>Create Match</Text>
              <Text style={styles.headerSubtitle}>A few details, then you’re on the field.</Text>
            </View>
          </View>
          <ScrollView contentContainerStyle={[styles.formScroll, { paddingBottom: 36 + insets.bottom }]} keyboardShouldPersistTaps="handled">
            <Text style={styles.formSectionTitle}>Match details</Text>
            <Field label="Tournament" value={tournament} onChangeText={setTournament} placeholder="Tournament or friendly" />
            <Field label="Venue" value={venue} onChangeText={setVenue} placeholder="Ground or venue name" />
            <Field label="Match date (optional)" value={matchDate} onChangeText={setMatchDate} placeholder="e.g. 14 Dec 2026" />
            <View style={styles.formDivider} />
            <Text style={styles.formSectionTitle}>Teams</Text>
            <Field label="Team A" value={teamA} onChangeText={setTeamA} placeholder="First team name" />
            <Field label="Team B" value={teamB} onChangeText={setTeamB} placeholder="Second team name" />
            <Field
              label="Team A squad (optional, separate names with commas)"
              value={teamAPlayers}
              onChangeText={setTeamAPlayers}
              placeholder="Add player names"
              multiline
            />
            <Field
              label="Team B squad (optional, separate names with commas)"
              value={teamBPlayers}
              onChangeText={setTeamBPlayers}
              placeholder="Add player names"
              multiline
            />
            <Text style={styles.fieldLabel}>Match format</Text>
            <View style={styles.formatChoices}>
              {MATCH_FORMATS.map((format) => (
                <Pressable
                  key={format.id}
                  onPress={() => selectFormat(format)}
                  style={[styles.formatChoice, matchFormat === format.id && styles.formatChoiceSelected]}
                >
                  <Text style={[styles.formatChoiceText, matchFormat === format.id && styles.formatChoiceTextSelected]}>
                    {format.label}
                  </Text>
                </Pressable>
              ))}
              <Pressable
                onPress={() => setMatchFormat('Custom')}
                style={[styles.formatChoice, matchFormat === 'Custom' && styles.formatChoiceSelected]}
              >
                <Text style={[styles.formatChoiceText, matchFormat === 'Custom' && styles.formatChoiceTextSelected]}>
                  Custom
                </Text>
              </Pressable>
            </View>
            <View style={styles.oversField}>
              <Text style={styles.fieldLabel}>Overs per innings</Text>
              <View style={styles.stepper}>
                <Pressable accessibilityRole="button" accessibilityLabel="Decrease overs" style={styles.stepperButton} onPress={() => adjustOvers(-1)}><Minus size={17} color={BLUE} /></Pressable>
                <TextInput
                  value={overs}
                  onChangeText={setOversAndFormat}
                  keyboardType="numeric"
                  style={styles.stepperInput}
                  accessibilityLabel="Overs per innings"
                />
                <Pressable accessibilityRole="button" accessibilityLabel="Increase overs" style={styles.stepperButton} onPress={() => adjustOvers(1)}><Plus size={17} color={BLUE} /></Pressable>
              </View>
            </View>
            <View style={styles.formDivider} />
            <Text style={styles.formSectionTitle}>Toss</Text>
            <Text style={styles.fieldLabel}>Toss won by</Text>
            <View style={styles.tossChoices}>
              {([{ id: 'A', name: teamA }, { id: 'B', name: teamB }] as const).map((team) => (
                <Pressable
                  key={team.id}
                  onPress={() => setTossWinner(team.id)}
                  style={[styles.tossChoice, tossWinner === team.id && styles.tossChoiceSelected]}
                >
                  <Text style={[styles.tossChoiceText, tossWinner === team.id && styles.tossChoiceTextSelected]} numberOfLines={1}>
                    {team.name || `Team ${team.id}`}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={[styles.fieldLabel, styles.tossDecisionLabel]}>Chose to</Text>
            <View style={styles.tossChoices}>
              {(['bat', 'bowl'] as const).map((decision) => (
                <Pressable
                  key={decision}
                  onPress={() => setTossDecision(decision)}
                  style={[styles.tossChoice, tossDecision === decision && styles.tossChoiceSelected]}
                >
                  <Text style={[styles.tossChoiceText, tossDecision === decision && styles.tossChoiceTextSelected]}>
                    {decision === 'bat' ? 'Bat first' : 'Bowl first'}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.formDivider} />
            <Text style={styles.formSectionTitle}>Opening players</Text>
            <View style={styles.formRow}>
              <View style={styles.halfField}><Field label="Opening batter" value={opener} onChangeText={setOpener} placeholder="Batter name" /></View>
              <View style={styles.halfField}><Field label="Partner" value={partner} onChangeText={setPartner} placeholder="Batter name" /></View>
            </View>
            <Field label="Opening bowler" value={openingBowler} onChangeText={setOpeningBowler} placeholder="Bowler name" />
            <View style={styles.setupHint}><Text style={styles.setupHintText}>The toss selection sets the batting order automatically. You can continue scoring both innings on this device.</Text></View>
            <ActionButton label="Start Match" onPress={startMatch} style={styles.startMatchButton} />
            <Text style={styles.footerLine}>SCORE. STREAM. GROW.</Text>
          </ScrollView>
        </View>
      ) : null}

      {screen === 'scoring' && match && score ? (
        <View style={styles.screen}>
          <View style={[styles.scoreTopBar, { paddingTop: insets.top + 10 }]}>
            <Pressable accessibilityRole="button" onPress={() => setScreen('home')} style={styles.scoreBackButton}>
              <ArrowLeft size={23} color="#FFFFFF" />
            </Pressable>
            <View style={styles.scoreTopCopy}>
              <Text style={styles.scoreTopTeams} numberOfLines={1}>{match.teamA} vs {match.teamB}</Text>
              <Text style={styles.scoreTopTournament}>
                {[match.tournament, match.venue, match.matchDate, match.matchFormat, `Innings ${match.innings}`].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Pressable accessibilityRole="button" onPress={() => setScreen('broadcast')} style={styles.localPill}>
              <View style={styles.localPillDot} /><Text style={styles.localPillText}>LOCAL</Text>
            </Pressable>
          </View>
          {match.status === 'active' ? (
            <ScrollView contentContainerStyle={[styles.scoreScroll, { paddingBottom: 35 + insets.bottom }]} showsVerticalScrollIndicator={false}>
              <View style={styles.scoreboard}>
                <View style={styles.scoreboardTeamRow}>
                  <View style={styles.teamBadge}><Text style={styles.teamBadgeText}>{getBattingTeam(match).slice(0, 2).toUpperCase()}</Text></View>
                  <View style={styles.scoreboardNumbers}>
                    <Text style={styles.bigScore}>{score.runs}<Text style={styles.wicketScore}>/{score.wickets}</Text></Text>
                    <Text style={styles.oversText}>{formatOvers(score.legalBalls)} <Text style={styles.oversUnit}>OVERS</Text></Text>
                  </View>
                  <View style={styles.liveBadge}><View style={styles.liveDot} /><Text style={styles.liveTagText}>LIVE</Text></View>
                </View>
                <View style={styles.scoreboardBottom}>
                  <Text style={styles.scoreboardTeamName} numberOfLines={1}>{getBattingTeam(match)}</Text>
                  <Text style={styles.targetLabel}>{match.target ? `TARGET ${match.target}` : `${match.oversLimit} OVERS`}</Text>
                </View>
                <View style={styles.scoreAccent} />
              </View>

              <View style={styles.battingCard}>
                <View style={styles.cardHeadingRow}>
                  <Text style={styles.cardHeading}>AT THE CREASE</Text>
                  <Text style={styles.playerStatHeading}>R  B</Text>
                </View>
                {[score.striker, score.nonStriker].map((player, index) => {
                  const stats = score.batterStats[player] ?? { runs: 0, balls: 0, fours: 0, sixes: 0 };
                  return (
                    <View key={`${player}-${index}`} style={styles.playerRow}>
                      <View style={[styles.strikerDot, index === 0 && styles.strikerDotActive]} />
                      <Text style={styles.playerName} numberOfLines={1}>{player}{index === 0 ? '  *' : ''}</Text>
                      <Text style={styles.playerStat}>{stats.runs}  {stats.balls}</Text>
                    </View>
                  );
                })}
                <View style={styles.cardDivider} />
                <View style={styles.bowlerRow}>
                  <Text style={styles.bowlerLabel}>BOWLER</Text>
                  <Pressable onPress={() => { setNextBowler(match.bowler); setSheet('bowler'); }} style={styles.bowlerChange}>
                    <Text style={styles.bowlerName}>{match.bowler}</Text>
                    <View style={styles.bowlerChange}><Text style={styles.bowlerEdit}>Change</Text><ChevronRight size={13} color={BLUE} /></View>
                  </Pressable>
                </View>
              </View>

              <View style={styles.overStrip}>
                <View style={styles.overStripHeading}>
                  <Text style={styles.cardHeading}>THIS OVER</Text>
                  <Text style={styles.overCount}>{Math.floor(score.legalBalls / 6)}.{score.legalBalls % 6}</Text>
                </View>
                <View style={styles.ballRow}>
                  {recentBalls.length ? recentBalls.map((event) => (
                    <View key={event.id} style={[styles.ballToken, event.dismissed ? styles.ballWicket : null]}>
                      <Text style={[styles.ballTokenText, event.dismissed ? styles.ballWicketText : null]}>{formatDelivery(event)}</Text>
                    </View>
                  )) : <Text style={styles.noBallsText}>Tap a score to add the first ball</Text>}
                </View>
              </View>

              {match.target ? (
                <View style={styles.targetBanner}><Text style={styles.targetBannerText}>TARGET {match.target}  ·  NEED {Math.max(0, match.target - score.runs)} RUNS</Text></View>
              ) : null}

              <View style={styles.keypadHeading}>
                <Text style={styles.sectionTitle}>Score a delivery</Text>
                <Text style={styles.keypadHint}>Tap the outcome</Text>
              </View>
              <View style={styles.runGrid}>
                {[0, 1, 2, 3, 4, 6].map((runs) => (
                  <Pressable
                    accessibilityRole="button"
                    key={runs}
                    onPress={() => addRuns(runs)}
                    style={[styles.runButton, (runs === 4 || runs === 6) && styles.boundaryButton]}
                  >
                    <Text style={[styles.runButtonText, (runs === 4 || runs === 6) && styles.boundaryText]}>{runs}</Text>
                    {(runs === 4 || runs === 6) ? <Text style={styles.boundaryLabel}>BOUNDARY</Text> : null}
                  </Pressable>
                ))}
              </View>
              <View style={styles.specialActions}>
                <Pressable style={styles.specialButton} onPress={() => { setExtraRuns(0); setSheet('extras'); }}>
                  <Plus size={19} color={BLUE} /><Text style={styles.specialButtonLabel}>Extras</Text>
                </Pressable>
                <Pressable style={styles.specialButton} onPress={() => { setDismissedPlayer(score.striker); setNextBatter(''); setSheet('wicket'); }}>
                  <ShieldAlert size={19} color="#D93643" /><Text style={styles.specialButtonLabel}>Wicket</Text>
                </Pressable>
                <Pressable style={styles.specialButton} onPress={undoSnapshot ? redoLastDelivery : undoLastDelivery}>
                  <Undo2 size={19} color={BLUE} /><Text style={styles.specialButtonLabel}>{undoSnapshot ? 'Redo' : 'Undo'}</Text>
                </Pressable>
              </View>
              <View style={styles.bottomActions}>
                <ActionButton label="End Innings" variant="secondary" onPress={endInnings} style={styles.bottomButton} />
                <ActionButton label="Share Score" onPress={() => setSheet('share')} style={styles.bottomButton} />
              </View>
              <View style={styles.totalsLine}>
                <Text style={styles.totalsText}>EXTRAS {score.extras}</Text>
                <Text style={styles.totalsText}>BOWLER {score.bowlerRuns} RUNS</Text>
              </View>
              {storageMessage ? <Text style={styles.errorText}>{storageMessage}</Text> : null}
            </ScrollView>
          ) : (
            <ScrollView contentContainerStyle={[styles.resultScroll, { paddingBottom: 40 + insets.bottom }]}>
              <View style={styles.resultIcon}>
                {match.status === 'innings-break' ? <Pause size={27} color="#0867E8" /> : <Check size={29} color="#19A35B" />}
              </View>
              <Text style={styles.resultEyebrow}>{match.status === 'innings-break' ? 'INNINGS BREAK' : 'MATCH COMPLETE'}</Text>
              <Text style={styles.resultTitle}>{match.status === 'innings-break' ? `End of ${match.innings === 1 ? '1st' : '2nd'} innings` : 'That’s a wrap!'}</Text>
              <Text style={styles.resultTeam}>{getBattingTeam(match)}</Text>
              <Text style={styles.resultScore}>{score.runs}/{score.wickets}</Text>
              <Text style={styles.resultOvers}>({formatOvers(score.legalBalls)} overs)</Text>
              {match.status === 'innings-break' ? (
                <View style={styles.nextInningsCard}>
                  <Text style={styles.formSectionTitle}>Set up the chase</Text>
                  <Field label="Opening batter" value={secondBatter} onChangeText={setSecondBatter} placeholder="Batter name" />
                  <Field label="Partner" value={secondPartner} onChangeText={setSecondPartner} placeholder="Batter name" />
                  <Field label="Opening bowler" value={secondBowler} onChangeText={setSecondBowler} placeholder="Bowler name" />
                  <Text style={styles.chaseTarget}>Target: {score.runs + 1}</Text>
                  <ActionButton label="Continue to 2nd Innings" onPress={continueInnings} style={styles.resultAction} />
                  <ActionButton label={undoSnapshot ? 'Redo Last Ball' : 'Undo Last Ball'} onPress={undoSnapshot ? redoLastDelivery : undoLastDelivery} variant="secondary" style={styles.resultAction} />
                </View>
              ) : (
                <View style={styles.resultActions}>
                  {matchResult ? (
                    <View style={styles.matchResultCard}>
                      <Text style={styles.matchResultTitle}>{matchResult.title}</Text>
                      <Text style={styles.matchResultDetail}>{matchResult.detail}</Text>
                    </View>
                  ) : null}
                  <ActionButton label={undoSnapshot ? 'Redo Last Ball' : 'Undo Last Ball'} onPress={undoSnapshot ? redoLastDelivery : undoLastDelivery} variant="secondary" style={styles.resultAction} />
                  <ActionButton label="Back to Matches" onPress={() => setScreen('home')} style={styles.resultAction} />
                  <ActionButton label="Create New Match" onPress={() => setScreen('setup')} variant="secondary" style={styles.resultAction} />
                </View>
              )}
            </ScrollView>
          )}
        </View>
      ) : null}

      {screen !== 'setup' ? (
        <BottomNavigation
          activeTab={activeTab}
          bottomInset={insets.bottom}
          onNavigate={(tab) => {
            setSelectedTab(tab);
            if (tab === 'home' || tab === 'matches') {
              setSheet(null);
              setScreen('home');
            } else if (tab === 'analytics') {
              setSheet(null);
              setScreen(match ? 'scoring' : 'setup');
            } else {
              setSheet(null);
              setScreen('home');
            }
          }}
        />
      ) : null}

      <SheetFrame visible={sheet === 'wicket'} title="Wicket" subtitle="Record the dismissal and incoming batter." onClose={() => setSheet(null)}>
        <Text style={styles.sheetLabel}>DISMISSAL TYPE</Text>
        <View style={styles.choiceWrap}>
          {DISMISSALS.map((item) => (
            <Pressable key={item} onPress={() => setDismissal(item)} style={[styles.choiceChip, dismissal === item && styles.choiceChipSelected]}>
              <Text style={[styles.choiceChipText, dismissal === item && styles.choiceChipTextSelected]}>{item}</Text>
            </Pressable>
          ))}
        </View>
        {score ? (
          <View style={styles.sheetPlayerRow}>
            {[score.striker, score.nonStriker].map((player) => (
              <Pressable key={player} onPress={() => setDismissedPlayer(player)} style={[styles.dismissPlayer, dismissedPlayer === player && styles.dismissPlayerSelected]}>
                <Text style={[styles.dismissPlayerText, dismissedPlayer === player && styles.dismissPlayerTextSelected]}>{player}</Text>
                {dismissedPlayer === player ? <Check size={15} color={BLUE} /> : null}
              </Pressable>
            ))}
          </View>
        ) : null}
        {(dismissal === 'Caught' || dismissal === 'Run out') ? (
          <Field label="Fielder (optional)" value={fielder} onChangeText={setFielder} placeholder="Enter fielder name" />
        ) : null}
        {availableBatters.length ? (
          <View style={styles.squadPicker}>
            <Text style={styles.sheetLabel}>SQUAD PLAYERS</Text>
            <View style={styles.choiceWrap}>
              {availableBatters.map((player) => (
                <Pressable
                  key={player}
                  onPress={() => setNextBatter(player)}
                  style={[styles.choiceChip, nextBatter === player && styles.choiceChipSelected]}
                >
                  <Text style={[styles.choiceChipText, nextBatter === player && styles.choiceChipTextSelected]}>
                    {player}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
        <Field label="Next batter" value={nextBatter} onChangeText={setNextBatter} placeholder="Enter incoming batter" />
        <ActionButton label="Confirm Wicket" onPress={addWicket} style={styles.sheetAction} />
      </SheetFrame>

      <SheetFrame visible={sheet === 'extras'} title="Extras" subtitle="Select an extra and add any completed runs." onClose={() => setSheet(null)}>
        <View style={styles.extrasGrid}>
          {EXTRAS.map(({ kind }) => (
            <Pressable key={kind} onPress={() => selectExtra(kind)} style={[styles.extraChoice, extraKind === kind && styles.extraChoiceSelected]}>
              <Text style={[styles.extraChoiceTitle, extraKind === kind && styles.extraChoiceTitleSelected]}>{kind}</Text>
              <Text style={[styles.extraChoiceCaption, extraKind === kind && styles.extraChoiceCaptionSelected]}>
                {kind === 'Wide' || kind === 'No ball' ? '+1 penalty' : kind === 'Penalty' ? '+5 runs' : 'completed runs'}
              </Text>
            </Pressable>
          ))}
        </View>
        {extraKind !== 'Penalty' ? (
          <View style={styles.runStepperWrap}>
            <Text style={styles.sheetLabel}>COMPLETED RUNS</Text>
            <View style={styles.runStepper}>
              <Pressable accessibilityRole="button" accessibilityLabel="Decrease completed runs" style={styles.stepperButton} onPress={() => setExtraRuns(Math.max(0, extraRuns - 1))}><Minus size={17} color={BLUE} /></Pressable>
              <Text style={styles.runStepperValue}>{extraRuns}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Increase completed runs" style={styles.stepperButton} onPress={() => setExtraRuns(Math.min(6, extraRuns + 1))}><Plus size={17} color={BLUE} /></Pressable>
            </View>
          </View>
        ) : null}
        <ActionButton label="Add Extras" onPress={addExtra} style={styles.sheetAction} />
      </SheetFrame>

      <SheetFrame visible={sheet === 'bowler'} title="Change Bowler" subtitle="Update who is bowling the next delivery." onClose={() => setSheet(null)}>
        <Field label="Bowler" value={nextBowler} onChangeText={setNextBowler} placeholder="Bowler name" />
        <ActionButton label="Confirm Bowler" onPress={() => {
          if (!match || !nextBowler.trim()) {
            Alert.alert('Bowler name needed', 'Enter a name before continuing.');
            return;
          }
          setMatch({ ...match, bowler: nextBowler.trim() });
          setSheet(null);
        }} style={styles.sheetAction} />
      </SheetFrame>

      <SheetFrame visible={sheet === 'share'} title="Share Score" subtitle="Send the current score from this device." onClose={() => setSheet(null)}>
        <View style={styles.sharePreview}>
          <Text style={styles.sharePreviewTeams}>{match ? `${match.teamA}  vs  ${match.teamB}` : 'No active match'}</Text>
          <Text style={styles.sharePreviewScore}>{match && score ? `${score.runs}/${score.wickets}` : '—'}</Text>
          <Text style={styles.sharePreviewCaption}>LOCAL DEMO SCORE · NOT A PUBLIC LIVE LINK</Text>
        </View>
        <ActionButton label="Share from device" onPress={() => { setSheet(null); void shareScore(); }} style={styles.sheetAction} />
        <Text style={styles.sheetFootnote}>Cloud score pages, OBS overlays and public links are not connected in this prototype.</Text>
      </SheetFrame>

      <SheetFrame visible={sheet === 'sync'} title="Sync Status" subtitle="Your score is stored locally on this device." onClose={() => setSheet(null)}>
        <View style={styles.syncStatusCard}>
          <View style={styles.syncSuccess}><CircleCheck size={23} color="#19A35B" /></View>
          <Text style={styles.syncStatusTitle}>Saved on this device</Text>
          <Text style={styles.syncStatusCopy}>Match data is kept between app launches. There is no cloud upload in this demo.</Text>
        </View>
        <View style={styles.syncDetails}>
          <View style={styles.syncDetailRow}><Text style={styles.syncDetailLabel}>Storage</Text><Text style={styles.syncDetailValue}>On device</Text></View>
          <View style={styles.syncDetailRow}><Text style={styles.syncDetailLabel}>Cloud sync</Text><Text style={styles.syncDetailPending}>Not connected</Text></View>
          <View style={styles.syncDetailRow}><Text style={styles.syncDetailLabel}>Broadcast overlay</Text><Text style={styles.syncDetailPending}>Not connected</Text></View>
        </View>
        <ActionButton label="Got it" variant="secondary" onPress={() => setSheet(null)} style={styles.sheetAction} />
      </SheetFrame>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F6F8FC' },
  screen: { flex: 1, backgroundColor: '#F6F8FC' },
  settingsScroll: { paddingHorizontal: 18 },
  settingsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 },
  settingsTitle: { color: NAVY, fontSize: 29, fontWeight: '900', letterSpacing: -0.8, marginTop: 3 },
  settingsAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#DFEAFE', alignItems: 'center', justifyContent: 'center' },
  settingsProfileCard: {
    height: 72,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: LINE,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    marginBottom: 20,
  },
  settingsProfileIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#EEF4FE', alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  settingsProfileCopy: { flex: 1 },
  settingsProfileName: { color: NAVY, fontSize: 14, fontWeight: '900' },
  settingsProfileMeta: { color: MUTED, fontSize: 11, marginTop: 3 },
  settingsSectionTitle: { color: '#7D8AA0', fontSize: 11, fontWeight: '900', letterSpacing: 0.7, textTransform: 'uppercase', marginBottom: 8, marginLeft: 2 },
  settingsCard: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: LINE, marginBottom: 20, overflow: 'hidden' },
  settingsRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 },
  settingsRowCopy: { flex: 1, paddingRight: 10 },
  settingsRowTitle: { color: NAVY, fontSize: 13, fontWeight: '800' },
  settingsRowMeta: { color: MUTED, fontSize: 10, marginTop: 3 },
  settingsDivider: { height: 1, backgroundColor: '#EFF3F8', marginHorizontal: 14 },
  settingsLinkRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 },
  settingsLinkIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: '#EEF4FE', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  settingsDangerIcon: { backgroundColor: '#FFF0F0' },
  settingsDangerText: { color: '#C94A4A' },
  settingsFooter: { color: '#A1ACC0', fontSize: 8, fontWeight: '900', letterSpacing: 1.4, textAlign: 'center', marginTop: 4 },
  bottomNavigation: { minHeight: 66, paddingTop: 5, flexDirection: 'row', backgroundColor: '#FFFFFF', borderTopWidth: 1, borderColor: LINE },
  bottomNavigationTab: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 1 },
  bottomNavigationLabel: { color: '#8996A9', fontSize: 10, fontWeight: '700' },
  bottomNavigationLabelSelected: { color: BLUE },
  homeScroll: { paddingHorizontal: 20, paddingTop: Platform.OS === 'android' ? 38 : 54, paddingBottom: 34 },
  topHeader: { height: 45, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brandLockup: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandMark: { width: 34, height: 34, borderRadius: 11, backgroundColor: BLUE, alignItems: 'center', justifyContent: 'center', transform: [{ skewY: '-7deg' }] },
  brandWord: { color: NAVY, fontSize: 22, fontWeight: '900', fontStyle: 'italic', letterSpacing: -1 },
  brandAccent: { color: BLUE },
  headerIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE, alignItems: 'center', justifyContent: 'center' },
  welcomeBlock: { marginTop: 26, marginBottom: 22 },
  eyebrow: { color: BLUE, fontSize: 10, fontWeight: '800', letterSpacing: 1.8, marginBottom: 7 },
  pageTitle: { color: NAVY, fontSize: 27, lineHeight: 33, fontWeight: '800', letterSpacing: -0.5 },
  pageSubtitle: { color: MUTED, fontSize: 13, marginTop: 5, lineHeight: 20 },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 11 },
  sectionTitle: { color: NAVY, fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  smallLink: { color: BLUE, fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  matchCard: { backgroundColor: '#FFFFFF', borderRadius: 20, borderWidth: 1, borderColor: '#E8EDF5', padding: 17, shadowColor: '#15305A', shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 7 }, elevation: 3 },
  matchCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  liveTag: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#EAF8F0', paddingHorizontal: 9, paddingVertical: 6, borderRadius: 20 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#1CB56A' },
  liveTagText: { fontSize: 9, color: '#168A50', fontWeight: '800', letterSpacing: 0.5 },
  matchTeams: { color: NAVY, fontSize: 16, fontWeight: '700', lineHeight: 23, marginTop: 12 },
  vsText: { fontSize: 12, color: MUTED, fontWeight: '500' },
  matchCardBottom: { marginTop: 15, paddingTop: 13, borderTopWidth: 1, borderColor: '#EFF2F7', flexDirection: 'row', alignItems: 'baseline', gap: 7 },
  matchScore: { color: NAVY, fontSize: 27, fontWeight: '900', letterSpacing: -1 },
  matchOvers: { color: MUTED, fontSize: 12, fontWeight: '600' },
  targetText: { marginLeft: 'auto', color: BLUE, fontSize: 11, fontWeight: '700' },
  emptyMatchCard: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 20, borderWidth: 1, borderColor: LINE, paddingHorizontal: 24, paddingVertical: 28 },
  emptyBall: { width: 48, height: 48, borderRadius: 17, backgroundColor: '#EAF2FF', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  emptyTitle: { color: NAVY, fontWeight: '800', fontSize: 15 },
  emptyCopy: { color: MUTED, fontSize: 12, textAlign: 'center', lineHeight: 18, marginTop: 5 },
  actionButton: { minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  primaryButton: { backgroundColor: BLUE, shadowColor: BLUE, shadowOpacity: 0.17, shadowRadius: 9, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  secondaryButton: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE6F2' },
  quietButton: { backgroundColor: '#F1F4F9' },
  dangerButton: { backgroundColor: '#FFF0F0', borderWidth: 1, borderColor: '#FFD9D9' },
  disabledButton: { opacity: 0.5 },
  actionButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', letterSpacing: 0.1 },
  secondaryButtonText: { color: NAVY },
  quietButtonText: { color: NAVY },
  dangerButtonText: { color: '#D93643' },
  homePrimaryAction: { marginTop: 13 },
  homeSecondaryAction: { marginTop: 10 },
  quickTitle: { marginTop: 26, marginBottom: 11 },
  quickActions: { flexDirection: 'row', gap: 10 },
  quickCard: { flex: 1, minHeight: 85, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: LINE, alignItems: 'center', justifyContent: 'center', padding: 8 },
  quickLabel: { color: NAVY, fontSize: 10, fontWeight: '700', marginTop: 4, textAlign: 'center' },
  localNotice: { flexDirection: 'row', gap: 10, backgroundColor: '#EEF4FF', borderRadius: 13, paddingHorizontal: 12, paddingVertical: 11, marginTop: 20, alignItems: 'flex-start' },
  localNoticeText: { flex: 1, color: '#516783', fontSize: 11, lineHeight: 17 },
  errorText: { color: '#B4232F', fontSize: 11, lineHeight: 16, marginTop: 10 },
  footerLine: { color: '#A6B1C1', fontSize: 9, fontWeight: '800', letterSpacing: 1.6, textAlign: 'center', marginTop: 28 },
  lightHeader: { minHeight: 80, paddingTop: Platform.OS === 'android' ? 26 : 47, paddingHorizontal: 18, paddingBottom: 13, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderColor: LINE, flexDirection: 'row', alignItems: 'center', gap: 13 },
  backButton: { width: 34, height: 36, justifyContent: 'center' },
  lightHeaderCopy: { flex: 1 },
  headerTitle: { color: NAVY, fontSize: 19, fontWeight: '800' },
  headerSubtitle: { color: MUTED, fontSize: 11, marginTop: 3 },
  formScroll: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 36 },
  formSectionTitle: { color: NAVY, fontSize: 14, fontWeight: '800', marginBottom: 12 },
  fieldWrap: { marginBottom: 12 },
  fieldLabel: { color: '#53627A', fontSize: 11, fontWeight: '700', marginBottom: 6 },
  input: { height: 47, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F1', paddingHorizontal: 13, color: NAVY, fontSize: 14, fontWeight: '600' },
  multilineInput: { height: 76, paddingTop: 11, textAlignVertical: 'top' },
  formDivider: { height: 1, backgroundColor: LINE, marginVertical: 10 },
  formRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 11, marginBottom: 12 },
  oversField: { flex: 1 },
  formatChoices: { flexDirection: 'row', gap: 7, marginBottom: 14 },
  formatChoice: { flex: 1, minWidth: 0, height: 42, borderRadius: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F1', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  formatChoiceSelected: { backgroundColor: '#EAF2FF', borderColor: '#AFCBFF' },
  formatChoiceText: { color: '#53627A', fontSize: 10, fontWeight: '700' },
  formatChoiceTextSelected: { color: BLUE },
  stepper: { height: 47, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F1', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepperButton: { width: 44, height: 43, alignItems: 'center', justifyContent: 'center' },
  stepperInput: { flex: 1, textAlign: 'center', color: NAVY, fontSize: 15, fontWeight: '800' },
  tossChoices: { flexDirection: 'row', gap: 9, marginBottom: 3 },
  tossDecisionLabel: { marginTop: 13 },
  tossChoice: { flex: 1, minWidth: 0, height: 43, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F1', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  tossChoiceSelected: { backgroundColor: '#EAF2FF', borderColor: '#AFCBFF' },
  tossChoiceText: { color: '#53627A', fontSize: 10, fontWeight: '700' },
  tossChoiceTextSelected: { color: BLUE },
  halfField: { flex: 1, minWidth: 0 },
  setupHint: { borderRadius: 11, backgroundColor: '#EEF4FF', padding: 11, marginTop: 1, marginBottom: 15 },
  setupHintText: { color: '#526986', fontSize: 11, lineHeight: 16 },
  startMatchButton: { marginTop: 2 },
  scoreTopBar: { backgroundColor: '#0B1C38', paddingTop: Platform.OS === 'android' ? 35 : 55, paddingHorizontal: 15, paddingBottom: 17, flexDirection: 'row', alignItems: 'center', gap: 10 },
  scoreBackButton: { width: 28, height: 35, justifyContent: 'center' },
  scoreTopCopy: { flex: 1 },
  scoreTopTeams: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  scoreTopTournament: { color: '#AFC2E1', fontSize: 10, marginTop: 4 },
  localPill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderColor: '#526681', borderWidth: 1, borderRadius: 20, paddingHorizontal: 8, paddingVertical: 6 },
  localPillDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#8DABDA' },
  localPillText: { color: '#D1DCF0', fontSize: 8, fontWeight: '800', letterSpacing: 0.5 },
  scoreScroll: { paddingHorizontal: 16, paddingTop: 15, paddingBottom: 35 },
  scoreboard: { position: 'relative', overflow: 'hidden', borderRadius: 18, backgroundColor: '#FFFFFF', paddingHorizontal: 16, paddingTop: 15, paddingBottom: 13, borderWidth: 1, borderColor: LINE, shadowColor: '#193961', shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  scoreboardTeamRow: { flexDirection: 'row', alignItems: 'center' },
  teamBadge: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#EEF4FF', alignItems: 'center', justifyContent: 'center' },
  teamBadgeText: { color: BLUE, fontSize: 12, fontWeight: '900' },
  scoreboardNumbers: { flex: 1, alignItems: 'center' },
  bigScore: { color: NAVY, fontSize: 34, fontWeight: '900', letterSpacing: -1 },
  wicketScore: { color: '#64738C', fontSize: 24, fontWeight: '700' },
  oversText: { color: '#53627A', fontSize: 12, fontWeight: '800', marginTop: -1 },
  oversUnit: { color: '#97A3B4', fontSize: 9, letterSpacing: 0.7 },
  liveBadge: { backgroundColor: '#EAF8F0', borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 6 },
  scoreboardBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, borderTopWidth: 1, borderColor: '#EEF2F7', paddingTop: 10 },
  scoreboardTeamName: { flex: 1, color: '#334560', fontSize: 11, fontWeight: '700', marginRight: 8 },
  targetLabel: { color: BLUE, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  scoreAccent: { position: 'absolute', top: 0, left: 0, width: 4, height: '100%', backgroundColor: BLUE },
  battingCard: { marginTop: 11, backgroundColor: '#FFFFFF', borderRadius: 16, padding: 13, borderWidth: 1, borderColor: LINE },
  cardHeadingRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  cardHeading: { color: '#8491A5', fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  playerStatHeading: { color: '#8491A5', fontSize: 9, fontWeight: '800', letterSpacing: 1, marginLeft: 'auto', marginRight: 5 },
  playerRow: { flexDirection: 'row', alignItems: 'center', height: 31 },
  strikerDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#D4DCE8', marginRight: 9 },
  strikerDotActive: { backgroundColor: BLUE },
  playerName: { flex: 1, color: NAVY, fontSize: 12, fontWeight: '700' },
  playerStat: { minWidth: 56, textAlign: 'right', color: NAVY, fontSize: 12, fontWeight: '800' },
  cardDivider: { height: 1, backgroundColor: '#EEF2F7', marginTop: 5, marginBottom: 9 },
  bowlerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bowlerLabel: { color: '#8491A5', fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  bowlerChange: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bowlerName: { color: NAVY, fontSize: 11, fontWeight: '700' },
  bowlerEdit: { color: BLUE, fontSize: 10, fontWeight: '700' },
  overStrip: { marginTop: 11, padding: 12, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE },
  overStripHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  overCount: { color: BLUE, fontSize: 11, fontWeight: '800' },
  ballRow: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 33, marginTop: 8 },
  ballToken: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#EFF4FB', alignItems: 'center', justifyContent: 'center' },
  ballTokenText: { color: '#43536C', fontSize: 9, fontWeight: '800' },
  ballWicket: { backgroundColor: '#FFF0F0' },
  ballWicketText: { color: '#D93643' },
  noBallsText: { color: '#A0AABD', fontSize: 11 },
  targetBanner: { backgroundColor: '#EAF2FF', paddingHorizontal: 12, paddingVertical: 9, borderRadius: 11, marginTop: 10 },
  targetBannerText: { color: BLUE, fontSize: 10, fontWeight: '800', letterSpacing: 0.5, textAlign: 'center' },
  keypadHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 18, marginBottom: 10 },
  keypadHint: { color: MUTED, fontSize: 10 },
  runGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  runButton: { width: '31.5%', minHeight: 59, flexGrow: 1, flexBasis: '30%', borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E0E7F1', alignItems: 'center', justifyContent: 'center' },
  runButtonText: { color: NAVY, fontSize: 22, fontWeight: '900' },
  boundaryButton: { borderColor: '#BBD3FF', backgroundColor: '#F0F6FF' },
  boundaryText: { color: BLUE },
  boundaryLabel: { color: '#7B9DD1', fontSize: 7, fontWeight: '800', letterSpacing: 0.7, marginTop: -1 },
  specialActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  specialButton: { flex: 1, height: 52, borderRadius: 13, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  specialButtonLabel: { color: NAVY, fontSize: 11, fontWeight: '800' },
  bottomActions: { flexDirection: 'row', gap: 9, marginTop: 13 },
  bottomButton: { flex: 1, minHeight: 47, paddingHorizontal: 8 },
  totalsLine: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 11, paddingHorizontal: 3 },
  totalsText: { color: '#8793A5', fontSize: 9, fontWeight: '800', letterSpacing: 0.7 },
  resultScroll: { alignItems: 'center', paddingHorizontal: 23, paddingTop: 28, paddingBottom: 40 },
  resultIcon: { height: 66, width: 66, borderRadius: 23, backgroundColor: '#E7F8EF', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  resultEyebrow: { color: BLUE, fontSize: 10, fontWeight: '900', letterSpacing: 1.7 },
  resultTitle: { color: NAVY, fontSize: 24, fontWeight: '900', textAlign: 'center', marginTop: 7 },
  resultTeam: { color: '#637189', fontSize: 14, fontWeight: '700', marginTop: 24 },
  resultScore: { color: NAVY, fontSize: 42, fontWeight: '900', marginTop: 3 },
  resultOvers: { color: MUTED, fontSize: 12, marginTop: -2 },
  nextInningsCard: { width: '100%', marginTop: 24, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE, borderRadius: 18, padding: 15 },
  chaseTarget: { color: BLUE, fontSize: 12, fontWeight: '800', marginTop: -2, marginBottom: 12 },
  resultActions: { width: '100%', marginTop: 27, gap: 10 },
  resultAction: { width: '100%' },
  matchResultCard: { width: '100%', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE, borderRadius: 16, padding: 15, alignItems: 'center' },
  matchResultTitle: { color: NAVY, fontSize: 16, fontWeight: '900', textAlign: 'center' },
  matchResultDetail: { color: MUTED, fontSize: 11, marginTop: 5, textAlign: 'center' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(7, 19, 39, 0.48)' },
  modalDismissArea: { flex: 1 },
  sheet: { backgroundColor: '#F7F9FC', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingHorizontal: 20, paddingBottom: Platform.OS === 'ios' ? 32 : 22, maxHeight: '90%' },
  sheetHandle: { width: 39, height: 4, borderRadius: 3, alignSelf: 'center', backgroundColor: '#CBD3E0', marginBottom: 14 },
  sheetHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 17 },
  sheetTitle: { color: NAVY, fontSize: 19, fontWeight: '900' },
  sheetSubtitle: { color: MUTED, fontSize: 11, marginTop: 4 },
  closeButton: { width: 31, height: 31, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E9EEF6' },
  sheetLabel: { color: '#8390A4', fontSize: 9, fontWeight: '900', letterSpacing: 1, marginBottom: 8 },
  choiceWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 13 },
  choiceChip: { paddingHorizontal: 11, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE },
  choiceChipSelected: { backgroundColor: '#EAF2FF', borderColor: '#AFCBFF' },
  choiceChipText: { color: '#53627A', fontSize: 10, fontWeight: '700' },
  choiceChipTextSelected: { color: BLUE },
  squadPicker: { marginBottom: 4 },
  sheetPlayerRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  dismissPlayer: { flex: 1, borderRadius: 11, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE },
  dismissPlayerSelected: { borderColor: '#9DBEFF', backgroundColor: '#EAF2FF' },
  dismissPlayerText: { color: '#53627A', fontSize: 10, fontWeight: '700' },
  dismissPlayerTextSelected: { color: BLUE },
  sheetAction: { marginTop: 7 },
  extrasGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  extraChoice: { flexBasis: '31%', flexGrow: 1, minHeight: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE, paddingHorizontal: 4 },
  extraChoiceSelected: { backgroundColor: '#EAF2FF', borderColor: '#AFCBFF' },
  extraChoiceTitle: { color: NAVY, fontSize: 11, fontWeight: '800' },
  extraChoiceTitleSelected: { color: BLUE },
  extraChoiceCaption: { color: '#8793A5', fontSize: 8, marginTop: 4 },
  extraChoiceCaptionSelected: { color: '#6185C0' },
  runStepperWrap: { marginTop: 15 },
  runStepper: { flexDirection: 'row', height: 45, backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: LINE, alignItems: 'center', justifyContent: 'space-between' },
  runStepperValue: { color: NAVY, fontSize: 16, fontWeight: '800' },
  sharePreview: { borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE, alignItems: 'center', padding: 19 },
  sharePreviewTeams: { color: '#596981', fontSize: 11, fontWeight: '700' },
  sharePreviewScore: { color: NAVY, fontSize: 37, fontWeight: '900', marginTop: 5 },
  sharePreviewCaption: { color: '#8591A4', fontSize: 8, fontWeight: '800', letterSpacing: 0.7, marginTop: 8, textAlign: 'center' },
  sheetFootnote: { color: '#7C899E', fontSize: 10, lineHeight: 15, textAlign: 'center', marginTop: 11, paddingHorizontal: 8 },
  syncStatusCard: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 15, borderWidth: 1, borderColor: LINE, paddingHorizontal: 20, paddingVertical: 18 },
  syncSuccess: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#E7F8EF', alignItems: 'center', justifyContent: 'center' },
  syncStatusTitle: { color: NAVY, fontSize: 14, fontWeight: '900', marginTop: 11 },
  syncStatusCopy: { color: MUTED, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 5 },
  syncDetails: { backgroundColor: '#FFFFFF', borderRadius: 13, paddingHorizontal: 13, marginTop: 10, borderWidth: 1, borderColor: LINE },
  syncDetailRow: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: '#F0F3F8' },
  syncDetailLabel: { color: '#66758D', fontSize: 10, fontWeight: '600' },
  syncDetailValue: { color: '#168A50', fontSize: 10, fontWeight: '800' },
  syncDetailPending: { color: '#8A96A9', fontSize: 10, fontWeight: '700' },
});

export default function App() {
  return (
    <SafeAreaProvider>
      <ScorerApp />
    </SafeAreaProvider>
  );
}
