// Relive: the squad's aftermovie (a hidden tab, so the bottom bar stays). Film or add clips (they upload to the `clips` bucket and the render laptop pre-analyses
// them), then "Make our aftermovie" asks the worker (aftermovie/worker.py) for a beat-synced cut; Claude tags the clips
// only on that tap. The squad picks the song first. Progress and the finished video arrive live (Realtime on clips, aftermovie_jobs, aftermovies).
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, Text, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer, VideoView } from 'expo-video';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useTabSpace } from '@/components/Glass';
import { Body, Button, Card, Header, Label, Row, RowGroup } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useFestival } from '@/store/festival';
import { C, F, R, S } from '@/lib/theme';
import type { Aftermovie } from '@/lib/types';

type ClipStatus = 'uploading' | 'uploaded' | 'analyzing' | 'ready' | 'failed';
type Clip = { id: string; user_id: string; squad_id: string; storage_path: string; status: ClipStatus; duration: number | null; thumb_path?: string | null; created_at: string };
type Job = {
  id: string;
  squad_id: string;
  status: 'queued' | 'working' | 'done' | 'failed';
  step: string | null;
  stats: { clips: number; minutes: number; moments: number; seconds: number; render_s: number } | null;
  aftermovie_id: string | null;
  error: string | null;
  created_at: string;
};

const MIN_CLIPS = 3;

// The songs the render laptop has (aftermovie/tracks/<id>.json). Both are royalty-free; the cut follows each one's beat.
const SONGS = [
  { id: 'sub_clair-no-copyright-music-620331', name: 'Dance', bpm: 123 },
  { id: 'the_mountain-baile-funk-618206', name: 'Funk', bpm: 112 },
] as const;
type SongId = (typeof SONGS)[number]['id'];
const songName = (id?: string | null) => SONGS.find((s) => s.id === id)?.name ?? null;
const MAX_BYTES = 50 * 1024 * 1024; // Supabase Free: 50 MB per file

const STATUS: Record<ClipStatus, { text: string; color: string }> = {
  uploading: { text: 'Uploading…', color: C.dim },
  uploaded: { text: 'Waiting for the editor', color: C.dim },
  analyzing: { text: 'Analysing…', color: C.ai },
  ready: { text: 'Ready', color: C.accent },
  failed: { text: "Couldn't read this clip", color: C.high },
};

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

const publicUrl = (bucket: string, path: string) => supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;

export default function ReliveScreen() {
  const { meId, users, aftermovies } = useFestival();
  const squadId = users.find((u) => u.id === meId)?.squad_id ?? null;
  const [clips, setClips] = useState<Clip[]>([]);
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null); // null = the newest aftermovie
  const [song, setSong] = useState<SongId>(SONGS[0].id);
  const scroll = useRef<ScrollViewInstance>(null);
  const tabSpace = useTabSpace(); // room for the floating tab bar

  // Clips and the latest render request for this squad, then live updates from the worker.
  useEffect(() => {
    if (!squadId) return;
    let alive = true;
    (async () => {
      const [c, j] = await Promise.all([
        supabase.from('clips').select('*').eq('squad_id', squadId).order('created_at', { ascending: false }),
        supabase.from('aftermovie_jobs').select('*').eq('squad_id', squadId).order('created_at', { ascending: false }).limit(1),
      ]);
      if (!alive) return;
      setClips((prev) => mergeClips(prev, (c.data ?? []) as Clip[]));
      setJob(((j.data ?? [])[0] as Job) ?? null);
    })();
    const ch = supabase
      .channel(`relive-${squadId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clips', filter: `squad_id=eq.${squadId}` }, (p) => {
        const row = p.new as Clip;
        if (row?.id) setClips((prev) => mergeClips(prev, [row]));
      })
      // Deletes carry only the id and can't be filtered by squad: removing an id we don't have is harmless.
      // (The worker deletes a squad's clips once their aftermovie is made, and anyone can remove their own.)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'clips' }, (p) => {
        const id = (p.old as { id?: string })?.id;
        if (id) setClips((prev) => prev.filter((c) => c.id !== id));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'aftermovie_jobs', filter: `squad_id=eq.${squadId}` }, (p) => {
        const row = p.new as Job;
        if (!row?.id) return;
        setJob((cur) => (!cur || cur.id === row.id || row.created_at >= cur.created_at ? row : cur));
        if (row.status === 'done') {
          setSelectedId(null); // jump to the new one; older ones stay in the list below
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
      })
      .subscribe();
    return () => {
      alive = false;
      supabase.removeChannel(ch);
    };
  }, [squadId]);

  const movies = useMemo(
    () => aftermovies.filter((a) => a.squad_id === squadId).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [aftermovies, squadId],
  );
  const shown = movies.find((m) => m.id === selectedId) ?? movies[0];
  // Numbered in upload order (oldest = #1), so the numbers don't shift when a new one arrives.
  const movieNo = useMemo(() => new Map([...movies].reverse().map((m, i) => [m.id, i + 1])), [movies]);
  const clipNo = useMemo(() => new Map([...clips].reverse().map((c, i) => [c.id, i + 1])), [clips]);
  const ready = clips.filter((c) => c.status === 'ready').length;
  const working = job?.status === 'queued' || job?.status === 'working';
  const latestStats = job?.status === 'done' && job.aftermovie_id === shown?.id ? job.stats : null;

  async function addClips(source: 'camera' | 'library') {
    if (!squadId || !meId) return;
    const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', source === 'camera' ? 'Allow the camera to film a clip.' : 'Allow access to your videos to add clips.');
      return;
    }
    const res =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: 15 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], allowsMultipleSelection: true, selectionLimit: 10 });
    if (res.canceled || !res.assets?.length) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setBusy(true);
    let skipped = 0;
    for (const a of res.assets) {
      if (a.fileSize && a.fileSize > MAX_BYTES) {
        skipped++;
        continue;
      }
      await uploadOne(a, squadId, meId, setClips).catch(() => skipped++);
    }
    setBusy(false);
    if (skipped) Alert.alert('Some clips were skipped', 'Clips must be under 50 MB (about 25 seconds). Try a shorter one.');
  }

  function removeClip(c: Clip) {
    Alert.alert(`Remove Video #${clipNo.get(c.id)}?`, 'It is deleted for the whole squad.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          setClips((prev) => prev.filter((x) => x.id !== c.id)); // optimistic
          await supabase.storage.from('clips').remove([c.storage_path, ...(c.thumb_path ? [c.thumb_path] : [])]);
          await supabase.from('clips').delete().eq('id', c.id);
        },
      },
    ]);
  }

  async function make() {
    if (!squadId || !meId) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const row = { id: uuid(), squad_id: squadId, requested_by: meId, status: 'queued' as const, track: song };
    setJob({ ...row, step: 'Sending to the editor', stats: null, aftermovie_id: null, error: null, created_at: new Date().toISOString() });
    const { error } = await supabase.from('aftermovie_jobs').insert(row);
    if (error) setJob((j) => (j && j.id === row.id ? { ...j, status: 'failed', step: null, error: 'No signal. Try again in a moment.' } : j));
  }

  if (!squadId) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
        <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: tabSpace }}>
          <Header back label="Squad aftermovie" title="Relive" accent={C.ai} />
          <Card>
            <Body>Join or create a squad first. Your squad's clips become one aftermovie, cut to the beat by AI.</Body>
          </Card>
          <Button title="Go to Squad" onPress={() => router.replace('/(tabs)/squad')} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: tabSpace }}>
        <Header back label="Squad aftermovie" title="Relive" accent={C.ai} />

        {working || job?.status === 'failed' ? <JobCard job={job!} onRetry={make} /> : null}

        {shown ? (
          <MovieCard key={shown.id} movie={shown} title={`Aftermovie #${movieNo.get(shown.id)}`} stats={latestStats} />
        ) : (
          <Card>
            <Body dim>No aftermovie yet. Add a few clips of the night, then let the AI cut them to the beat.</Body>
          </Card>
        )}

        {movies.length > 1 ? (
          <View style={{ gap: S.sm }}>
            <Label>All aftermovies</Label>
            <RowGroup>
              {movies.map((m) => (
                <Row
                  key={m.id}
                  icon={m.id === shown?.id ? 'play-circle' : 'film-outline'}
                  color={m.id === shown?.id ? C.ai : C.text}
                  title={`Aftermovie #${movieNo.get(m.id)}${m.id === movies[0].id ? ' · newest' : ''}`}
                  sub={new Date(m.created_at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                  onPress={
                    m.id === shown?.id
                      ? undefined
                      : () => {
                          Haptics.selectionAsync();
                          setSelectedId(m.id);
                          scroll.current?.scrollTo({ y: 0, animated: true });
                        }
                  }
                />
              ))}
            </RowGroup>
          </View>
        ) : null}

        <View style={{ gap: S.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Label>Squad clips</Label>
            <Text style={{ color: C.dim, fontFamily: F.medium, fontSize: 13 }}>{ready} ready · vertical works best</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: S.sm }}>
            <View style={{ flex: 1 }}>
              <Button title="Film a clip" kind="ghost" onPress={() => addClips('camera')} disabled={busy} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Add from phone" kind="ghost" onPress={() => addClips('library')} disabled={busy} />
            </View>
          </View>
          {clips.length ? (
            <RowGroup>
              {clips.slice(0, 12).map((c) => (
                <ClipRow
                  key={c.id}
                  clip={c}
                  title={`Video #${clipNo.get(c.id)}`}
                  sub={[
                    STATUS[c.status].text,
                    c.duration ? `${Math.round(c.duration)} s` : null,
                    c.user_id === meId ? null : users.find((u) => u.id === c.user_id)?.name,
                  ].filter(Boolean).join(' · ')}
                  onRemove={c.user_id === meId && !working && c.status !== 'uploading' ? () => removeClip(c) : undefined}
                />
              ))}
            </RowGroup>
          ) : movies.length ? (
            <Text style={{ color: C.faint, fontFamily: F.body, fontSize: 12 }}>
              Clips are deleted once your aftermovie is made. Add new ones for the next.
            </Text>
          ) : null}
        </View>

        <View style={{ gap: S.sm }}>
          <Label>Song</Label>
          <View style={{ flexDirection: 'row', gap: S.sm }}>
            {SONGS.map((s) => (
              <SongChoice
                key={s.id}
                name={s.name}
                bpm={s.bpm}
                selected={song === s.id}
                disabled={working}
                onPress={() => {
                  Haptics.selectionAsync();
                  setSong(s.id);
                }}
              />
            ))}
          </View>
        </View>

        <View style={{ gap: S.xs }}>
          <Button
            title={working ? 'Making it…' : movies.length ? 'Make a new aftermovie' : 'Make our aftermovie'}
            color={C.ai}
            onPress={make}
            disabled={working || ready < MIN_CLIPS}
          />
          <Text style={{ color: C.faint, fontFamily: F.body, fontSize: 12, textAlign: 'center' }}>
            {ready < MIN_CLIPS ? `Add at least ${MIN_CLIPS} clips (${ready} ready)` : 'AI watches every clip and cuts the best moments to the beat. About 30 seconds.'}
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function mergeClips(prev: Clip[], rows: Clip[]): Clip[] {
  const byId = new Map(prev.map((c) => [c.id, c]));
  for (const r of rows) byId.set(r.id, { ...byId.get(r.id), ...r });
  return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

async function uploadOne(a: ImagePicker.ImagePickerAsset, squadId: string, meId: string, setClips: (f: (p: Clip[]) => Clip[]) => void) {
  const id = uuid();
  const ext = (a.fileName?.split('.').pop() ?? a.uri.split('.').pop() ?? 'mov').toLowerCase();
  const path = `${squadId}/${id}.${ext}`;
  const local: Clip = { id, user_id: meId, squad_id: squadId, storage_path: path, status: 'uploading', duration: a.duration ? a.duration / 1000 : null, created_at: new Date().toISOString() };
  setClips((p) => mergeClips(p, [local]));
  try {
    const body = await (await fetch(a.uri)).arrayBuffer();
    // Weak festival signal: try the upload a few times with backoff before giving up.
    for (let attempt = 0; ; attempt++) {
      const { error } = await supabase.storage.from('clips').upload(path, body, { contentType: a.mimeType ?? 'video/quicktime', upsert: true });
      if (!error) break;
      if (attempt >= 2) throw error;
      await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
    }
    const { error } = await supabase.from('clips').insert({ id, user_id: meId, squad_id: squadId, storage_path: path });
    if (error) throw error;
    setClips((p) => mergeClips(p, [{ ...local, status: 'uploaded' }]));
  } catch (e) {
    setClips((p) => mergeClips(p, [{ ...local, status: 'failed' }]));
    throw e;
  }
}

/** One clip: small first-frame thumbnail (made by the worker), name, status, and an X for your own clips. */
function ClipRow({ clip, title, sub, onRemove }: { clip: Clip; title: string; sub: string; onRemove?: () => void }) {
  const st = STATUS[clip.status];
  const thumb = clip.thumb_path ? publicUrl('clips', clip.thumb_path) : null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, paddingHorizontal: 16, backgroundColor: C.card }}>
      <View style={{ width: 36, height: 64, borderRadius: R.sm, overflow: 'hidden', backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' }}>
        {thumb ? (
          <Image source={{ uri: thumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={200} />
        ) : (
          <Ionicons name="videocam-outline" size={17} color={st.color} />
        )}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 15 }}>{title}</Text>
        <Text style={{ color: clip.status === 'ready' ? C.dim : st.color, fontFamily: F.body, fontSize: 13 }} numberOfLines={1}>{sub}</Text>
      </View>
      {clip.status === 'uploading' || clip.status === 'analyzing' ? (
        <ActivityIndicator color={st.color} />
      ) : onRemove ? (
        <Pressable
          onPress={onRemove}
          hitSlop={10}
          accessibilityLabel={`Remove ${title}`}
          style={({ pressed }) => ({ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? C.cardHi : C.surface, borderWidth: 1, borderColor: C.border })}
        >
          <Ionicons name="close" size={16} color={C.dim} />
        </Pressable>
      ) : null}
    </View>
  );
}

function JobCard({ job, onRetry }: { job: Job; onRetry: () => void }) {
  if (job.status === 'failed') {
    return (
      <Card glow={C.high}>
        <Label color={C.high}>Aftermovie failed</Label>
        <Body dim>{job.error ?? 'Something went wrong.'}</Body>
        <Button title="Try again" kind="ghost" color={C.ai} onPress={onRetry} />
      </Card>
    );
  }
  return (
    <Card glow={C.ai}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
        <ActivityIndicator color={C.ai} />
        <View style={{ flex: 1, gap: 2 }}>
          <Label color={C.ai}>AI is editing</Label>
          <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 16 }}>{job.step ?? 'Waiting for the editor'}</Text>
        </View>
      </View>
    </Card>
  );
}

function MovieCard({ movie, title, stats }: { movie: Aftermovie; title: string; stats: Job['stats'] }) {
  const url = publicUrl('aftermovies', movie.storage_path);
  const player = useVideoPlayer(url, (p) => {
    p.loop = true;
  });
  return (
    <Card glow={C.ai} style={{ gap: S.sm }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Label color={C.ai}>{title}</Label>
        <Text style={{ color: C.faint, fontFamily: F.medium, fontSize: 12 }}>
          {new Date(movie.created_at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
        </Text>
      </View>
      <View style={{ borderRadius: R.md, overflow: 'hidden', backgroundColor: C.surface, alignSelf: 'center', width: '82%', aspectRatio: 9 / 16 }}>
        <VideoView player={player} style={{ width: '100%', height: '100%' }} contentFit="cover" nativeControls />
      </View>
      {stats ? (
        <Text style={{ color: C.ai, fontFamily: F.medium, fontSize: 13, textAlign: 'center' }}>
          AI watched {stats.clips} clips ({stats.minutes} min) and picked {stats.moments} moments
        </Text>
      ) : null}
      {songName(movie.track) ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <Ionicons name="musical-notes" size={14} color={C.dim} />
          <Text style={{ color: C.dim, fontFamily: F.medium, fontSize: 13 }}>Cut to {songName(movie.track)}</Text>
        </View>
      ) : null}
      {movie.caption ? <Body dim style={{ textAlign: 'center' }}>{movie.caption}</Body> : null}
      <Button
        title="Share"
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          Share.share({ message: `${movie.caption ?? 'Our aftermovie'}\n${url}`, url });
        }}
      />
    </Card>
  );
}

/** One song to cut to: name and tempo; the picked one glows in the AI colour. */
function SongChoice({ name, bpm, selected, disabled, onPress }: { name: string; bpm: number; selected: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || selected}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => ({
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: R.md,
        borderWidth: selected ? 1.5 : 1,
        borderColor: selected ? C.ai : C.border,
        backgroundColor: pressed ? C.cardHi : C.card,
        opacity: disabled && !selected ? 0.5 : 1,
      })}
    >
      <Ionicons name={selected ? 'musical-notes' : 'musical-notes-outline'} size={20} color={selected ? C.ai : C.dim} />
      <View style={{ gap: 1 }}>
        <Text style={{ color: selected ? C.text : C.dim, fontFamily: F.bold, fontSize: 16 }}>{name}</Text>
        <Text style={{ color: C.faint, fontFamily: F.body, fontSize: 12 }}>{bpm} BPM</Text>
      </View>
    </Pressable>
  );
}
