import { notFound } from 'next/navigation';
import { getStudio } from '@/lib/api';
import Book from './Book';

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) notFound();
  const studio = await getStudio(slug);
  if (!studio || !studio.services.length) notFound();
  return <Book slug={slug} studio={studio} />;
}

// Always fresh: slots and payment state change by the minute.
export const instant = false;
