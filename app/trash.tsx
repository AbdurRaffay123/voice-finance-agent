import { RouteError } from '@/components';
import { TrashScreen } from '@/features/transactions/TrashScreen';

export { RouteError as ErrorBoundary };
export default function Trash() { return <TrashScreen />; }
