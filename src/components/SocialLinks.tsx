import { Globe } from 'lucide-react';
import { siFacebook, siInstagram, siWhatsapp, siYoutube } from 'simple-icons';
import { cn } from '@/lib/utils';

/**
 * Ratna Group social links. Brand glyphs come from simple-icons; LinkedIn is
 * rendered as its "in" wordmark because simple-icons no longer ships it.
 * Every link opens in a new tab with an accessible label.
 */
const LINKS: {
  label: string;
  href: string;
  path?: string;
  text?: string;
  globe?: boolean;
}[] = [
  { label: 'Ratna Group on Facebook', href: 'https://www.facebook.com/ratnagroup.co.in', path: siFacebook.path },
  { label: 'Ratna Group on Instagram', href: 'https://www.instagram.com/ratnagroup/', path: siInstagram.path },
  {
    label: 'Ratna Group on LinkedIn',
    href: 'https://www.linkedin.com/company/ratna-group?originalSubdomain=in',
    text: 'in',
  },
  { label: 'WhatsApp Channel', href: 'https://whatsapp.com/channel/0029Vb6Se1v0rGiQ3HKjF61G', path: siWhatsapp.path },
  { label: 'YouTube channel', href: 'https://www.youtube.com/channel/UCfBm9hOaUSbMXuyIVofkbew', path: siYoutube.path },
  { label: 'Ratna Group website', href: 'https://ratnacorp.com', globe: true },
];

export function SocialLinks({ light = false, className }: { light?: boolean; className?: string }) {
  return (
    <ul className={cn('flex flex-wrap items-center gap-2', className)} aria-label="Ratna Group social links">
      {LINKS.map((link) => (
        <li key={link.label}>
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={link.label}
            title={link.label}
            className={cn(
              'flex h-9 w-9 items-center justify-center rounded-xl border transition',
              light
                ? 'border-white/12 bg-white/5 text-white/70 hover:border-brand-300/50 hover:bg-white/10 hover:text-white'
                : 'border-ink/10 bg-white text-ink-500 hover:border-brand-300 hover:text-brand-700',
            )}
          >
            {link.path ? (
              <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
                <path d={link.path} fill="currentColor" />
              </svg>
            ) : link.text ? (
              <span className="text-[13px] font-extrabold leading-none tracking-tight" aria-hidden>
                {link.text}
              </span>
            ) : (
              <Globe className="h-4 w-4" aria-hidden />
            )}
          </a>
        </li>
      ))}
    </ul>
  );
}
