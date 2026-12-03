import { notFound } from 'next/navigation';
import { Playground } from './Playground';
import { shouldHideDevPlayground } from './guard';

export default function DevSchedulerPage() {
  if (shouldHideDevPlayground(process.env.NODE_ENV)) notFound();
  return <Playground />;
}
