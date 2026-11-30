import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { AppText, Button, ErrorState } from '@/components';
import { LibError } from '@/lib/currency';
import { dropReplays, makeReplay } from './audioStore';

type State = 'idle' | 'loading' | 'playing';
/** Plays the recording. The readable copy exists only while it plays. */
export function Replay({ path }: { path: string | null }) {
  const [state, setState] = useState<State>('idle');
  const [error, setError] = useState<unknown>(null);
  const player = useRef<AudioPlayer | null>(null);
  /** Goes up when playing is stopped, so a copy that was still being made is thrown away. */
  const turn = useRef(0), making = useRef(0);
  const stop = useCallback(() => {
    turn.current++;
    const p = player.current;
    player.current = null;
    try { p?.pause(); p?.remove(); } catch { /* already gone */ }
    dropReplays();
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'background') { stop(); setState('idle'); } });
    return () => { sub.remove(); stop(); };
  }, [stop]);
  const play = async (from: string) => {
    const mine = ++turn.current;
    making.current++;
    setError(null); setState('loading');
    try {
      const uri = await makeReplay(from);
      making.current--;
      if (mine !== turn.current) { if (player.current === null && making.current === 0) dropReplays(); return; }
      const p = createAudioPlayer(uri);
      player.current = p;
      p.addListener('playbackStatusUpdate', (s) => {
        if (mine !== turn.current) return;
        if (s.error) setError(new LibError('AUDIO_PLAY', s.error));
        if (s.error || s.didJustFinish) { stop(); setState('idle'); }
      });
      p.play();
      setState('playing');
    } catch (e) { making.current = Math.max(0, making.current - 1); if (mine === turn.current) { stop(); setState('idle'); setError(e); } }
  };
  if (path === null) return <AppText tone="inkMuted">The sound was deleted as planned. The text is kept.</AppText>;
  return (
    <View className="gap-2">
      {error !== null ? <ErrorState compact title="The recording cannot be played" error={error} /> : null}
      <Button label={state === 'playing' ? 'Stop playing' : 'Play recording'} icon={state === 'playing' ? 'square' : 'play'} kind="secondary" saving={state === 'loading'}
        onPress={() => { if (state === 'playing') { stop(); setState('idle'); } else void play(path); }} />
    </View>
  );
}
