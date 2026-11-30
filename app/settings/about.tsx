import Constants from 'expo-constants';
import { AboutScreen } from '@/features/settings/SettingsScreens';

export { RouteError as ErrorBoundary } from '@/components/Gate';
export default function About() { return <AboutScreen version={Constants.expoConfig?.version ?? null} />; }
