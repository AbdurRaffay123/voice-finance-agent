import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { todayLocal, type LocalDate } from '@/lib/dates';
import { useSetting } from './SettingsProvider';

/** Today's local date, honouring the day-cutoff setting. Moves on by itself at the day change and when the app comes back. */
export function useToday(): LocalDate {
  const cutoff = useSetting('dayCutoffHour');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, 60_000), sub = AppState.addEventListener('change', (s) => { if (s === 'active') tick(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, []);
  return todayLocal(now, cutoff);
}
