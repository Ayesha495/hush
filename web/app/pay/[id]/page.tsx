import { notFound } from 'next/navigation';
import Advance from '@/lib/Advance';

// Where the client sends the advance (JazzCash, Easypaisa or bank), then waits for the owner's confirm.
export default async function Pay({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  return <Advance id={id} />;
}

// Always fresh: slots and payment state change by the minute.
export const instant = false;
