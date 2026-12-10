import * as ImagePicker from 'expo-image-picker';
import { ImagePlus, Trash2 } from 'lucide-react-native';
import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import {
  OverlayAssetKey,
  OverlayBranding,
  OverlayLayout,
  OverlaySponsor,
} from '../services/overlay';

const layouts: { key: OverlayLayout; label: string; detail: string }[] = [
  { key: 'broadcast', label: 'Sky Blue', detail: 'Bright, clean lower third' },
  { key: 'compact', label: 'Midnight', detail: 'Electric blue broadcast bar' },
  { key: 'split', label: 'Stadium Live', detail: 'Field-inspired score strip' },
  { key: 'premium', label: 'Champion Gold', detail: 'Royal purple and gold' },
  { key: 'neon', label: 'Redline', detail: 'Dark score dial with red trim' },
  { key: 'ticker', label: 'Ice Blue', detail: 'Modern light score bar' },
];

const previewPalettes: Record<OverlayLayout, {
  background: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  edge: string;
}> = {
  broadcast: { background: '#E8F1FF', surface: '#D5E5FF', text: '#102443', muted: '#607695', accent: '#1976F3', edge: '#A9C9F5' },
  compact: { background: '#07172B', surface: '#10243C', text: '#F6F9FF', muted: '#9AB0CA', accent: '#1686F8', edge: '#246094' },
  premium: { background: '#160A2A', surface: '#24133A', text: '#FFF0BE', muted: '#D3C5E5', accent: '#E4B84F', edge: '#D5A331' },
  split: { background: '#07182A', surface: '#102A42', text: '#F7FAFF', muted: '#A3BED7', accent: '#1686F8', edge: '#18A77A' },
  ticker: { background: '#E8F2FF', surface: '#D7E8FF', text: '#102443', muted: '#607695', accent: '#1878F4', edge: '#9DC6FF' },
  neon: { background: '#090B11', surface: '#141821', text: '#F8FAFC', muted: '#9CA7B6', accent: '#FF394D', edge: '#E63540' },
};

function LayoutPreview({ layout }: { layout: OverlayLayout }) {
  const isCompact = layout === 'compact';
  const isPremium = layout === 'premium';
  const isSplit = layout === 'split';
  const isTicker = layout === 'ticker';
  const isNeon = layout === 'neon';
  const palette = previewPalettes[layout];

  return (
    <View
      style={[
        styles.preview,
        { backgroundColor: palette.background, borderColor: palette.edge },
        isPremium && styles.previewPremium,
        isSplit && styles.previewSplit,
        isTicker && styles.previewTicker,
        isNeon && styles.previewNeon,
      ]}
    >
      {isPremium ? <View style={[styles.previewTopEdge, { backgroundColor: palette.accent }]} /> : null}
      {isSplit ? <View style={[styles.previewStadiumField, { backgroundColor: palette.edge }]} /> : null}
      {isSplit ? (
        <View style={styles.previewStadiumLights}>
          <View style={styles.previewStadiumLight} />
          <View style={styles.previewStadiumLight} />
          <View style={styles.previewStadiumLight} />
          <View style={styles.previewStadiumLight} />
        </View>
      ) : null}
      <View style={styles.previewMatchHeader}>
        {isPremium ? <Text style={styles.previewTrophy}>🏆</Text> : null}
        <View style={[styles.previewMatchLogo, { backgroundColor: palette.accent, borderColor: palette.edge }]}>
          <Text style={styles.previewBadgeText}>N</Text>
        </View>
        <Text numberOfLines={1} style={[styles.previewMatchName, { color: palette.text }]}>
          NEPAL PREMIER LEAGUE
        </Text>
      </View>
      <View style={styles.previewHeader}>
        <View style={styles.previewLive}>
          <View style={[styles.previewLiveDot, { backgroundColor: palette.accent }]} />
          <Text style={[styles.previewLiveText, { color: palette.text }]}>LIVE</Text>
        </View>
      </View>
      <View
        style={[
          styles.previewContent,
          isTicker && styles.previewTickerContent,
        ]}
      >
        <View style={[styles.previewTeams, isSplit && styles.previewSplitTeams]}>
          <View style={styles.previewTeam}>
            <View style={[styles.previewBadge, { backgroundColor: palette.accent }]}>
              <Text style={styles.previewBadgeText}>K</Text>
            </View>
            <Text style={[styles.previewTeamName, { color: palette.text }]}>KALINGA</Text>
          </View>
          <View style={styles.previewTeam}>
            <View style={[styles.previewBadge, { backgroundColor: palette.surface, borderColor: palette.edge }]}>
              <Text style={[styles.previewBadgeText, { color: palette.text }]}>E</Text>
            </View>
            <Text style={[styles.previewTeamName, { color: palette.muted }]}>EVEREST</Text>
          </View>
        </View>
        <View
          style={[
            styles.previewScoreBlock,
            { backgroundColor: palette.surface, borderColor: palette.edge },
            isNeon && styles.previewNeonScoreBlock,
            isTicker && styles.previewTickerScoreBlock,
          ]}
        >
          {!isCompact ? (
            <Text style={[styles.previewInnings, { color: palette.muted }]}>INNINGS 2</Text>
          ) : null}
          <Text style={[styles.previewScore, { color: palette.text }, isNeon && styles.previewNeonScore]}>
            662/1
          </Text>
        </View>
        <View style={styles.previewStats}>
          <Text style={[styles.previewOvers, { color: palette.text }]}>18.4 OV</Text>
          {!isCompact ? (
            <Text style={[styles.previewRunRate, { color: palette.muted }]}>CRR 35.46</Text>
          ) : null}
        </View>
      </View>
      {!isCompact && !isTicker ? (
        <View style={[styles.previewSponsor, { backgroundColor: palette.edge }]} />
      ) : null}
    </View>
  );
}

export function OverlayGraphicsEditor({
  branding,
  ready,
  sessionReady,
  onChange,
  onUploadAsset,
}: {
  branding: OverlayBranding;
  ready: boolean;
  sessionReady: boolean;
  onChange: (branding: OverlayBranding) => void;
  onUploadAsset: (assetKey: OverlayAssetKey, base64: string) => Promise<void>;
}) {
  const [uploadingKey, setUploadingKey] = useState<OverlayAssetKey | null>(null);
  const [uploadError, setUploadError] = useState('');

  const update = (changes: Partial<OverlayBranding>) => {
    onChange({ ...branding, ...changes });
  };

  const updateSponsor = (index: number, changes: Partial<OverlaySponsor>) => {
    const sponsors = branding.sponsors.map((sponsor, sponsorIndex) =>
      sponsorIndex === index ? { ...sponsor, ...changes } : sponsor,
    );
    update({ sponsors });
  };

  const selectImage = async (assetKey: OverlayAssetKey) => {
    setUploadError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.65,
        base64: true,
      });
      if (result.canceled) return;

      const asset = result.assets[0];
      if (!asset.base64) throw new Error('The selected image could not be prepared for upload.');
      const padding = asset.base64.endsWith('==') ? 2 : asset.base64.endsWith('=') ? 1 : 0;
      if (asset.base64.length * 0.75 - padding > 512 * 1024) {
        throw new Error('Choose a smaller image. Overlay logos must be under 512 KB.');
      }

      setUploadingKey(assetKey);
      await onUploadAsset(assetKey, asset.base64);
      setUploadError('');
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Could not upload this image.');
    } finally {
      setUploadingKey(null);
    }
  };

  const imageButton = (assetKey: OverlayAssetKey, label: string, uploaded: boolean) => (
    <View style={styles.logoActions}>
      <Pressable
        accessibilityRole="button"
        disabled={!sessionReady || Boolean(uploadingKey)}
        onPress={() => void selectImage(assetKey)}
        style={[styles.imageButton, (!sessionReady || Boolean(uploadingKey)) && styles.disabled]}
      >
        <ImagePlus size={15} color="#0867E8" />
        <Text style={styles.imageButtonText}>
          {uploadingKey === assetKey ? 'Uploading…' : uploaded ? `Replace ${label}` : `Add ${label}`}
        </Text>
      </Pressable>
      {uploaded ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${label}`}
          disabled={!ready || Boolean(uploadingKey)}
          onPress={() => {
            if (assetKey === 'match-logo') update({ matchLogo: null });
            else if (assetKey === 'team-a') update({ teamALogo: null });
            else if (assetKey === 'team-b') update({ teamBLogo: null });
            else {
              const sponsorIndex = Number(assetKey.slice(-1)) - 1;
              updateSponsor(sponsorIndex, { assetKey: null });
            }
          }}
          style={[styles.removeButton, Boolean(uploadingKey) && styles.disabled]}
        >
          <Trash2 size={15} color="#B94751" />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Overlay graphics</Text>
      <Text style={styles.description}>
        Choose a look, edit match labels, and add logos. Changes sync to your live OBS or PRISM Desktop source.
      </Text>

      <Text style={styles.fieldLabel}>STYLE</Text>
      <View style={styles.layoutsGrid}>
        {layouts.map((layout) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Select ${layout.label} overlay design`}
            accessibilityState={{ selected: branding.layout === layout.key }}
            disabled={!ready}
            key={layout.key}
            onPress={() => update({ layout: layout.key })}
            style={[styles.layoutChoice, branding.layout === layout.key && styles.choiceSelected, !ready && styles.disabled]}
          >
            <LayoutPreview layout={layout.key} />
            <Text style={[styles.choiceTitle, branding.layout === layout.key && styles.choiceTextSelected]}>
              {layout.label}
            </Text>
            <Text style={styles.choiceDetail}>{layout.detail}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.fieldLabel}>MATCH DETAILS</Text>
      <TextInput
        accessibilityLabel="Match name on overlay"
        editable={ready}
        maxLength={80}
        onChangeText={(tournament) => update({ tournament })}
        placeholder="Match / tournament name"
        placeholderTextColor="#8B98AA"
        style={styles.input}
        value={branding.tournament}
      />
      {imageButton('match-logo', 'match logo', Boolean(branding.matchLogo))}
      <View style={styles.inputRow}>
        <TextInput
          accessibilityLabel="Venue on overlay"
          editable={ready}
          maxLength={60}
          onChangeText={(venue) => update({ venue })}
          placeholder="Venue"
          placeholderTextColor="#8B98AA"
          style={[styles.input, styles.halfInput]}
          value={branding.venue}
        />
        <TextInput
          accessibilityLabel="Match date on overlay"
          editable={ready}
          maxLength={32}
          onChangeText={(matchDate) => update({ matchDate })}
          placeholder="Date"
          placeholderTextColor="#8B98AA"
          style={[styles.input, styles.halfInput]}
          value={branding.matchDate}
        />
      </View>

      <Text style={styles.fieldLabel}>TEAM NAMES AND LOGOS</Text>
      <TextInput
        accessibilityLabel="Team A display name"
        editable={ready}
        maxLength={48}
        onChangeText={(teamAName) => update({ teamAName })}
        placeholder="Team A name"
        placeholderTextColor="#8B98AA"
        style={styles.input}
        value={branding.teamAName}
      />
      {imageButton('team-a', 'team A logo', Boolean(branding.teamALogo))}
      <TextInput
        accessibilityLabel="Team B display name"
        editable={ready}
        maxLength={48}
        onChangeText={(teamBName) => update({ teamBName })}
        placeholder="Team B name"
        placeholderTextColor="#8B98AA"
        style={styles.input}
        value={branding.teamBName}
      />
      {imageButton('team-b', 'team B logo', Boolean(branding.teamBLogo))}

      <Text style={styles.fieldLabel}>SPONSORS</Text>
      {branding.sponsors.map((sponsor, index) => {
        const key = `sponsor-${index + 1}` as OverlayAssetKey;
        return (
          <View key={key} style={styles.sponsorRow}>
            <TextInput
              accessibilityLabel={`Sponsor ${index + 1} name`}
              editable={ready}
              maxLength={48}
              onChangeText={(name) => updateSponsor(index, { name })}
              placeholder={`Sponsor ${index + 1} name`}
              placeholderTextColor="#8B98AA"
              style={[styles.input, styles.sponsorInput]}
              value={sponsor.name}
            />
            {imageButton(key, `sponsor ${index + 1} logo`, Boolean(sponsor.assetKey))}
          </View>
        );
      })}

      <Text style={styles.helper}>
        {!ready
          ? 'Loading saved overlay graphics…'
          : sessionReady
          ? 'Images are uploaded to this private overlay session so the encoder can display them.'
          : 'Create the overlay link first to upload logos. Names and styles can be prepared now.'}
      </Text>
      {uploadError ? <Text accessibilityRole="alert" style={styles.error}>{uploadError}</Text> : null}
    </View>
  );
}

const styles = {
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E1E8F2',
    borderRadius: 17,
    padding: 15,
    marginTop: 12,
  },
  title: { color: '#102443', fontSize: 14, fontWeight: '900' as const },
  description: { color: '#71809A', fontSize: 10, lineHeight: 15, marginTop: 5 },
  fieldLabel: { color: '#71809A', fontSize: 9, fontWeight: '900' as const, letterSpacing: 0.8, marginTop: 16, marginBottom: 7 },
  choiceRow: { flexDirection: 'row' as const, gap: 7 },
  layoutsGrid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, justifyContent: 'space-between' as const, rowGap: 8 },
  layoutChoice: {
    width: '48%',
    minHeight: 122,
    borderWidth: 1,
    borderColor: '#E1E8F2',
    borderRadius: 10,
    padding: 8,
  },
  choiceSelected: { borderColor: '#0867E8', backgroundColor: '#EDF4FF' },
  choiceTitle: { color: '#203654', fontSize: 10, fontWeight: '900' as const },
  choiceTextSelected: { color: '#0867E8' },
  choiceDetail: { color: '#71809A', fontSize: 8, lineHeight: 12, marginTop: 3 },
  preview: {
    position: 'relative' as const,
    height: 64,
    flexDirection: 'column' as const,
    justifyContent: 'space-between' as const,
    overflow: 'hidden' as const,
    borderWidth: 1,
    borderRadius: 7,
    padding: 5,
    marginBottom: 7,
  },
  previewPremium: { borderRadius: 10 },
  previewSplit: { borderLeftWidth: 3 },
  previewTicker: { borderRadius: 15 },
  previewNeon: { borderWidth: 1.5 },
  previewTopEdge: { position: 'absolute' as const, top: 0, right: 0, left: 0, height: 2 },
  previewStadiumField: { position: 'absolute' as const, right: 0, bottom: 0, left: 0, height: 3 },
  previewStadiumLights: { position: 'absolute' as const, top: 1, right: 0, left: 0, zIndex: 1, height: 4, flexDirection: 'row' as const, justifyContent: 'space-evenly' as const },
  previewStadiumLight: { width: 8, height: 2, borderRadius: 2, backgroundColor: '#E8F7FF' },
  previewMatchHeader: { position: 'absolute' as const, top: 4, left: 5, zIndex: 2, maxWidth: '70%', flexDirection: 'row' as const, alignItems: 'center' as const, gap: 3 },
  previewMatchLogo: { width: 10, height: 10, alignItems: 'center' as const, justifyContent: 'center' as const, borderWidth: 1, borderRadius: 5 },
  previewMatchName: { flexShrink: 1, fontSize: 4.5, fontWeight: '900' as const, letterSpacing: 0.2 },
  previewHeader: { position: 'absolute' as const, top: 4, right: 5, zIndex: 2, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 4 },
  previewTrophy: { fontSize: 10 },
  previewLive: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 2, marginLeft: 'auto' },
  previewLiveDot: { width: 4, height: 4, borderRadius: 2 },
  previewLiveText: { fontSize: 4.5, fontWeight: '900' as const },
  previewContent: { flex: 1, flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, gap: 3 },
  previewTickerContent: { gap: 4 },
  previewTeams: { flex: 1, gap: 4 },
  previewSplitTeams: { flex: 1.1, justifyContent: 'center' as const },
  previewTeam: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 2 },
  previewBadge: { width: 9, height: 9, alignItems: 'center' as const, justifyContent: 'center' as const, borderWidth: 1, borderRadius: 5 },
  previewBadgeText: { color: '#FFFFFF', fontSize: 5, fontWeight: '900' as const },
  previewTeamName: { flexShrink: 1, fontSize: 5, fontWeight: '900' as const },
  previewScoreBlock: { minWidth: 37, alignItems: 'center' as const, justifyContent: 'center' as const, borderWidth: 1, borderRadius: 6, paddingHorizontal: 4, paddingVertical: 2 },
  previewNeonScoreBlock: { width: 34, height: 34, minWidth: 34, borderRadius: 17 },
  previewTickerScoreBlock: { minWidth: 43, paddingVertical: 4, borderRadius: 10 },
  previewInnings: { fontSize: 4, fontWeight: '800' as const, letterSpacing: 0.2 },
  previewScore: { fontSize: 11, fontWeight: '900' as const, letterSpacing: -0.5 },
  previewNeonScore: { fontSize: 8 },
  previewStats: { minWidth: 26, gap: 2, alignItems: 'flex-start' as const },
  previewOvers: { fontSize: 5, fontWeight: '900' as const },
  previewRunRate: { fontSize: 4, fontWeight: '700' as const },
  previewSponsor: { width: '28%', height: 2, borderRadius: 1, opacity: 0.75 },
  input: {
    minHeight: 41,
    borderWidth: 1,
    borderColor: '#E1E8F2',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    color: '#203654',
    fontSize: 11,
    marginBottom: 7,
  },
  inputRow: { flexDirection: 'row' as const, gap: 8 },
  halfInput: { flex: 1 },
  logoActions: { flexDirection: 'row' as const, alignItems: 'center' as const, marginTop: -1, marginBottom: 8 },
  imageButton: {
    minHeight: 34,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    borderWidth: 1,
    borderColor: '#DCE8F7',
    borderRadius: 9,
    paddingHorizontal: 9,
  },
  imageButtonText: { color: '#0867E8', fontSize: 9, fontWeight: '800' as const },
  removeButton: { width: 34, height: 34, alignItems: 'center' as const, justifyContent: 'center' as const, marginLeft: 5 },
  disabled: { opacity: 0.45 },
  sponsorRow: { marginBottom: 2 },
  sponsorInput: { marginBottom: 6 },
  helper: { color: '#71809A', fontSize: 9, lineHeight: 14, marginTop: 6 },
  error: { color: '#C03440', fontSize: 10, lineHeight: 14, marginTop: 7 },
};
