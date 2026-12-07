import './splash.css';
import './splash-embed.css';
import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { requestExpandedMode } from '@devvit/web/client';
import { SignalIcon } from './splash-ui';

function ReceiverScope() {
  return (
    <section className="receiver-panel" aria-label="Mt. Aurora receiver display">
      <div className="receiver-topline">
        <span className="receiver-state"><i /> RECEIVER ONLINE</span>
        <span className="receiver-station">MT. AURORA / 07</span>
      </div>

      <div className="scope-window" aria-hidden="true">
        <div className="scope-grid" />
        <div className="scope-ring scope-ring-outer" />
        <div className="scope-ring scope-ring-middle" />
        <div className="scope-ring scope-ring-inner" />
        <div className="scope-crosshair scope-crosshair-x" />
        <div className="scope-crosshair scope-crosshair-y" />
        <div className="scope-sweep" />
        <svg className="scope-waveform" viewBox="0 0 520 260" preserveAspectRatio="none">
          <path className="scope-baseline" d="M0 130H520" />
          <path className="scope-wave" d="M0 130 L48 130 L58 125 L66 136 L76 130 L91 130 L100 121 L107 143 L116 130 L145 130 L154 126 L163 134 L173 130 L191 130 L203 113 L211 151 L220 130 L246 130 L255 126 L263 134 L271 130 L295 130 L305 118 L314 143 L324 130 L346 130 L356 124 L365 136 L374 130 L395 130 L405 102 L415 160 L425 130 L448 130 L458 126 L467 134 L476 130 L520 130" />
          <circle className="scope-lock" cx="415" cy="102" r="5" />
        </svg>
        <div className="scope-corner scope-corner-tl" />
        <div className="scope-corner scope-corner-tr" />
        <div className="scope-corner scope-corner-bl" />
        <div className="scope-corner scope-corner-br" />
        <div className="scope-readout scope-readout-left">NOISE FLOOR <b>-72 DB</b></div>
        <div className="scope-readout scope-readout-right">CARRIER <b>DETECTED</b></div>
      </div>

      <div className="receiver-bottomline">
        <span>FREQUENCY SCAN</span>
        <div className="frequency-bars" aria-hidden="true">
          {Array.from({ length: 28 }, (_, index) => (
            <i key={index} className={index > 18 && index < 23 ? 'hot' : index % 4 === 0 ? 'bright' : ''} />
          ))}
        </div>
        <span>READY</span>
      </div>
      <div className="receiver-caption">LISTEN CLOSELY. THE RARER SIGNAL IS WORTH MORE.</div>
    </section>
  );
}

function Splash() {
  useEffect(() => {
    // Existing posts may have a saved REGULAR height from the previous release.
    // Normalize the current post to TALL once; the server skips the write after that.
    void fetch('/api/inline-post-layout', { method: 'POST' }).catch((error) => {
      console.warn('[SIGNAL] Could not normalize inline post height:', error);
    });
  }, []);

  return (
    <main className="splash-screen">
      <div className="splash-atmosphere" aria-hidden="true">
        <div className="splash-starfield" />
        <div className="splash-horizon" />
      </div>

      <div className="splash-wrap">
        <header className="splash-header">
          <div className="splash-identity">
            <div className="splash-mark"><SignalIcon size={30} /></div>
            <div>
              <div className="splash-wordmark">SIGNAL<span>.</span></div>
              <div className="splash-tagline">FIND THE SIGNAL IN THE NOISE.</div>
            </div>
          </div>
          <div className="splash-header-status">
            <span className="header-status-dot" />
            DAILY TRANSMISSION
            <b>AVAILABLE</b>
          </div>
        </header>

        <section className="splash-hero">
          <div className="splash-copy">
            <div className="splash-eyebrow"><span>01</span> / INCOMING TRANSMISSION</div>
            <h1>Can you hear<br /><em>what others miss?</em></h1>
            <p className="splash-intro">
              Seven prompts. One answer each. Search the catalog, trust what you know,
              and chase the answers most people overlook.
            </p>
            <button
              className="splash-play"
              onClick={(event) => requestExpandedMode(event.nativeEvent, 'game')}
            >
              <span className="play-button-icon"><span /></span>
              <span className="play-button-copy">
                <strong>BEGIN TODAY'S SCAN</strong>
                <small>SEVEN QUESTIONS · ONE DAILY CHALLENGE</small>
              </span>
              <span className="play-arrow" aria-hidden="true">↗</span>
            </button>
            <div className="splash-promise">
              <span><i /> PROGRESS SAVES AUTOMATICALLY</span>
              <span>NO TWO DAYS ALIKE</span>
            </div>
          </div>

          <ReceiverScope />
        </section>

        <section className="splash-specs" aria-label="Today's scan details">
          <div className="spec-item">
            <span className="spec-number">07</span>
            <span className="spec-copy"><b>TRANSMISSIONS</b><small>ONE ANSWER EACH</small></span>
          </div>
          <div className="spec-rule" />
          <div className="spec-item">
            <span className="spec-number">25<span className="spec-unit">SEC</span></span>
            <span className="spec-copy"><b>PER QUESTION</b><small>MAKE IT COUNT</small></span>
          </div>
          <div className="spec-rule" />
          <div className="spec-item">
            <span className="spec-number">700</span>
            <span className="spec-copy"><b>MAXIMUM SCORE</b><small>RARITY REWARDED</small></span>
          </div>
          <div className="spec-explainer">
            <span className="spec-explainer-mark">↗</span>
            <span><b>KNOW THE OBSCURE.</b><small>Less familiar accepted answers can earn more points.</small></span>
          </div>
        </section>

        <footer className="splash-footer">
          <div><span className="footer-signal-dot" /> A NEW SCAN ARRIVES DAILY</div>
          <span>THE SAME SEVEN PROMPTS FOR EVERY LISTENER</span>
          <span className="footer-station">LISTENING POST A-17 <i>·</i> MT. AURORA</span>
        </footer>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode><Splash /></React.StrictMode>
);
