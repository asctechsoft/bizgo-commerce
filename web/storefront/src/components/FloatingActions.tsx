import { getTranslations } from 'next-intl/server';
import { serverApi } from '@/lib/api';
import { FloatingActionsClient, type ChatFaq } from './FloatingActionsClient';

type Qa = { q: string; a: string };
/** Illustration per question, in the order the questions are listed (files in /public/chat). */
const ICONS = ['shop', 'boxes', 'tag', 'truck', 'return', 'calc'] as const;

/**
 * Corner buttons: scroll-to-top, Zalo (only when the owner configured a Zalo link) and the quick-help chat.
 * The chat is NOT an AI assistant: it answers from the published FAQ and forwards questions to staff.
 */
export async function FloatingActions() {
  const t = await getTranslations();
  let zalo: string | null = null;
  try {
    zalo = (await serverApi().content.siteInfo()).contact.social.zalo;
  } catch {
    // Site info is optional here: never break every page because of a corner widget.
  }
  const wholesale = t.raw('wholesale.faq') as Qa[];
  const contact = t.raw('contact.faq') as Qa[];
  // The five wholesale answers plus "how do I request a wholesale quote" from the contact page.
  const picked = [...wholesale, ...contact.slice(0, 1)].slice(0, ICONS.length);
  const faq: ChatFaq[] = picked.map((f, i) => ({ ...f, icon: ICONS[i]! }));
  return <FloatingActionsClient zaloUrl={zalo} faq={faq} />;
}
