// Relive: the squad's aftermovie (a hidden tab, so the bottom bar stays). Film or add clips (they upload to the `clips` bucket and the render laptop pre-analyses
// them), then "Make our aftermovie" asks the worker (aftermovie/worker.py) for a beat-synced cut; Claude tags the clips
// only on that tap. Progress and the finished video arrive live (Realtime on clips, aftermovie_jobs, aftermovies).
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Share, Text, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer, VideoView } from 'expo-video';
import { router } from 'expo-router';

import { useTabSpace } from '@/components/Glass';
import { Body, Button, Card, Header, Label, Row, RowGroup } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useFestival } from '@/store/festival';
import { C, F, R, S } from '@/lib/theme';
import type { Aftermovie } from '@/lib/types';

type ClipStatus = 'uploading' | 'uploaded' | 'analyzing' | 'ready' | 'failed';
type Clip = { id: string; user_id: string; squad_id: string; storage_path: string; status: ClipStatus; duration: number | null; created_at: string };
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

  async function make() {
    if (!squadId || !meId) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const row = { id: uuid(), squad_id: squadId, requested_by: meId, status: 'queued' as const };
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
                <Row
                  key={c.id}
                  icon="videocam-outline"
                  color={STATUS[c.status].color}
                  title={`Video #${clipNo.get(c.id)}`}
                  sub={[
                    STATUS[c.status].text,
                    c.duration ? `${Math.round(c.duration)} s` : null,
                    c.user_id === meId ? null : users.find((u) => u.id === c.user_id)?.name,
                  ].filter(Boolean).join(' · ')}
                  right={c.status === 'uploading' || c.status === 'analyzing' ? <ActivityIndicator color={STATUS[c.status].color} /> : undefined}
                />
              ))}
            </RowGroup>
          ) : null}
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
