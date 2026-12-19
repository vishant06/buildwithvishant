import { useEffect, useRef, useState } from 'react';
import {
  BookOpen, CalendarDays, Check, Code2, Copy, Download, ExternalLink,
  FileDown, Github, ShieldCheck, Smartphone, Sparkles, Terminal,
} from 'lucide-react';
import Seo from '../components/Seo.jsx';
import styles from './Download.module.css';

const APK_URL = 'https://github.com/vishant06/buildwithvishant/releases/download/v1.0.0/BuildWithVishant-v1.0.0.apk';
const RELEASES_URL = 'https://github.com/vishant06/buildwithvishant/releases';
const SHA256 = '06c1b52a0ca96bdcea99fbac7b6a56ca9d3d4235ff123b0dad0372be414b9d5c';

const highlights = [
  { icon: BookOpen, title: 'Programming notes', text: 'Browse guides and community PDFs, search by subject, and save documents for later.' },
  { icon: Code2, title: 'Mobile code playground', text: 'Edit multi-file projects, run code with the online sandbox, and sync saved projects.' },
  { icon: Sparkles, title: 'AI learning assistant', text: 'Ask questions, revisit conversations, and get help with your studies.' },
];

const steps = [
  'Download the APK using the button above.',
  'Open the downloaded file from your browser or Files app.',
  'If Android asks, allow installs from this source in Settings, then return to the installer.',
  'Tap Install and open BuildWithVishant when installation finishes.',
];

async function copyChecksum() {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(SHA256);
      return;
    } catch {
      // Some browsers deny clipboard access even on HTTPS.
    }
  }

  const field = document.createElement('textarea');
  const previousFocus = document.activeElement;
  field.value = SHA256;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } finally {
    field.remove();
    previousFocus?.focus();
  }
  if (!copied) throw new Error('Clipboard unavailable');
}

export default function DownloadPage() {
  const [copyState, setCopyState] = useState('idle');
  const resetTimer = useRef(null);

  useEffect(() => () => window.clearTimeout(resetTimer.current), []);

  const handleCopy = async () => {
    window.clearTimeout(resetTimer.current);
    try {
      await copyChecksum();
      setCopyState('copied');
    } catch {
      setCopyState('error');
    }
    resetTimer.current = window.setTimeout(() => setCopyState('idle'), 4000);
  };

  return (
    <div className={styles.page}>
      <Seo
        title="Download BuildWithVishant for Android | v1.0.0"
        description="Download the BuildWithVishant Android APK v1.0.0, explore its learning features, and verify the SHA-256 checksum."
        path="/download"
      />

      <section className={styles.hero} aria-labelledby="download-heading">
        <div className={styles.heroContent}>
          <span className="eyebrow"><Smartphone size={16} aria-hidden="true" /> Android app</span>
          <div className={styles.brand}>
            <img src="/logo-tab.png" alt="" width="56" height="56" />
            <span>BuildWithVishant</span>
          </div>
          <h1 id="download-heading">Your developer learning platform, on Android.</h1>
          <p className={styles.intro}>Explore programming notes, practice in the code playground, and ask the AI learning assistant wherever you study.</p>
          <div className={styles.actions}>
            <a className="btn primary" href={APK_URL}><Download size={19} aria-hidden="true" /> Download for Android</a>
            <a className={styles.releaseLink} href={RELEASES_URL}><Github size={17} aria-hidden="true" /> All releases <ExternalLink size={14} aria-hidden="true" /></a>
          </div>
          <p className={styles.caption}><FileDown size={15} aria-hidden="true" /> APK download from GitHub Releases</p>
        </div>
        <div className={styles.art} aria-hidden="true">
          <div className={styles.orbit} />
          <div className={styles.phone}>
            <div className={styles.speaker} />
            <div className={styles.screen}>
              <img src="/logo-tab.png" alt="" width="44" height="44" />
              <strong>BuildWithVishant</strong>
              <span>Build. Learn. Share.</span>
              <div className={styles.phoneTiles}>
                <div><BookOpen size={19} /> Notes</div>
                <div><Terminal size={19} /> Playground</div>
                <div><Sparkles size={19} /> AI assistant</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.facts} aria-label="Release details">
        <div><Smartphone size={20} aria-hidden="true" /><span>Version<strong>v1.0.0</strong></span></div>
        <div><FileDown size={20} aria-hidden="true" /><span>APK size<strong>Approx. 99 MB</strong></span></div>
        <div><CalendarDays size={20} aria-hidden="true" /><span>Released<strong>19 December 2026</strong></span></div>
      </section>

      <section className={styles.section} aria-labelledby="new-heading">
        <div className={styles.sectionHeading}>
          <span className="eyebrow">Version 1.0.0</span>
          <h2 id="new-heading">What’s New</h2>
          <p>The first Android release brings core learning tools to your phone.</p>
        </div>
        <div className={styles.highlights}>
          {highlights.map(({ icon: Icon, title, text }) => (
            <article className={styles.card} key={title}>
              <span className={styles.icon}><Icon size={21} aria-hidden="true" /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="install-heading">
        <div className={styles.sectionHeading}>
          <span className="eyebrow">Getting started</span>
          <h2 id="install-heading">Install on Android</h2>
        </div>
        <ol className={styles.steps}>
          {steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
        <p className={styles.note}><ShieldCheck size={19} aria-hidden="true" /> Only install APKs from sources you trust. You can turn off permission to install from this source afterward.</p>
      </section>

      <section className={styles.checksum} aria-labelledby="checksum-heading">
        <div className={styles.checksumHeading}>
          <span className={styles.icon}><ShieldCheck size={21} aria-hidden="true" /></span>
          <div><h2 id="checksum-heading">Verify the APK</h2><p>Compare the downloaded file’s SHA-256 hash with the value below.</p></div>
        </div>
        <div className={styles.hashRow}>
          <code>{SHA256}</code>
          <button type="button" onClick={handleCopy} className={styles.copyButton}>
            {copyState === 'copied' ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
            {copyState === 'copied' ? 'Copied' : 'Copy checksum'}
          </button>
        </div>
        <span className={styles.status} role="status">
          {copyState === 'copied' ? 'Checksum copied to clipboard.' : copyState === 'error' ? 'Copy failed. Select and copy the checksum above.' : ''}
        </span>
      </section>
    </div>
  );
}
