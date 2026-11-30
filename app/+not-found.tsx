import { router } from 'expo-router';
import { EmptyState } from '@/components/States';
import { Screen } from '@/components/Screen';

export default function NotFound() {
  return <Screen title="Page not found"><EmptyState icon="circle-help" title="This page does not exist" message="It may have been moved or removed." actionLabel="Go to Home" onAction={() => router.replace('/')} /></Screen>;
}
