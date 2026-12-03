import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { TERMS_VERSION } from 'constants/legal';

/**
 * Tiny, safe markdown subset for the legal texts (T212). Supported: `#`/`##`/`###` headings,
 * paragraphs, `**bold**`, `*`/`-` bullets, `1.` ordered items and blank-line separation.
 * Everything else is plain text. Output is React elements only: no HTML is ever injected.
 */
export type LegalBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; start: number; items: string[] };

export function parseLegalMarkdown(source: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
  };

  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') {
      flushParagraph();
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      const [, hashes = '#', text = ''] = heading;
      flushParagraph();
      blocks.push({ kind: 'heading', level: hashes.length, text });
      continue;
    }

    const bullet = /^[*-]\s+(.*)$/.exec(line);
    const ordered = /^(\d+)\.\s+(.*)$/.exec(line);
    if (bullet) {
      const [, text = ''] = bullet;
      flushParagraph();
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'ul') last.items.push(text);
      else blocks.push({ kind: 'ul', items: [text] });
      continue;
    }
    if (ordered) {
      const [, digits = '1', text = ''] = ordered;
      const number = Number(digits);
      flushParagraph();
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'ol' && last.start + last.items.length === number) last.items.push(text);
      else blocks.push({ kind: 'ol', start: number, items: [text] });
      continue;
    }

    paragraph.push(line);
  }
  flushParagraph();
  return blocks;
}

/** Splits on `**…**`; odd segments are bold. Unbalanced markers stay as literal text. */
function renderInline(text: string): ReactNode[] {
  return text.split(/\*\*(.+?)\*\*/).map((part, index) =>
    index % 2 === 1 ? <strong key={index}>{part}</strong> : part,
  );
}

function renderBlock(block: LegalBlock, index: number): ReactNode {
  switch (block.kind) {
    case 'heading':
      // The page supplies the document's h1, so markdown `#` maps to h2 and so on.
      if (block.level === 1) {
        return (
          <h2 key={index} className="text-lg font-semibold text-gray-900">
            {renderInline(block.text)}
          </h2>
        );
      }
      if (block.level === 2) {
        return (
          <h3 key={index} className="text-base font-semibold text-gray-900">
            {renderInline(block.text)}
          </h3>
        );
      }
      return (
        <h4 key={index} className="text-sm font-semibold text-gray-900">
          {renderInline(block.text)}
        </h4>
      );
    case 'paragraph':
      return <p key={index}>{renderInline(block.text)}</p>;
    case 'ul':
      return (
        <ul key={index} className="list-disc space-y-1 pl-6">
          {block.items.map((item, i) => (
            <li key={i}>{renderInline(item)}</li>
          ))}
        </ul>
      );
    case 'ol':
      return (
        <ol key={index} start={block.start} className="list-decimal space-y-1 pl-6">
          {block.items.map((item, i) => (
            <li key={i}>{renderInline(item)}</li>
          ))}
        </ol>
      );
  }
}

type LegalDocumentProps = {
  /** Page heading (h1). */
  title: string;
  /** Markdown source (one of the constants in `constants/`). */
  markdown: string;
};

export function LegalDocument({ title, markdown }: LegalDocumentProps) {
  return (
    <article className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight text-gray-900">{title}</h1>
      <div role="note" className="flex flex-col gap-1 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
        <p className="font-medium">{esPR.legal.preliminaryNotice}</p>
        <p className="text-xs">{esPR.legal.versionLabel(TERMS_VERSION)}</p>
      </div>
      <div className="flex flex-col gap-4 text-sm leading-6 text-gray-700">
        {parseLegalMarkdown(markdown).map((block, index) => renderBlock(block, index))}
      </div>
    </article>
  );
}
