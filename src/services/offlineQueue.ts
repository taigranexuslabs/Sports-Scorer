import AsyncStorage from '@react-native-async-storage/async-storage';

export type QueuedDelivery = {
  id: string;
  matchId: string;
  event: Record<string, unknown>;
  createdAt: number;
};

const QUEUE_KEY = 'sports-scorer-offline-event-queue-v1';

export async function readQueue(): Promise<QueuedDelivery[]> {
  const value = await AsyncStorage.getItem(QUEUE_KEY);
  if (!value) return [];
  const parsed: unknown = JSON.parse(value);
  return Array.isArray(parsed) ? (parsed as QueuedDelivery[]) : [];
}

export async function enqueueDelivery(item: QueuedDelivery): Promise<QueuedDelivery[]> {
  const queue = await readQueue();
  if (queue.some((entry) => entry.id === item.id)) return queue;
  const next = [...queue, item];
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(next));
  return next;
}

export async function removeDelivered(ids: string[]): Promise<void> {
  const queue = await readQueue();
  const removed = new Set(ids);
  await AsyncStorage.setItem(
    QUEUE_KEY,
    JSON.stringify(queue.filter((entry) => !removed.has(entry.id))),
  );
}
