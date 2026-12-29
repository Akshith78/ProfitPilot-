import { useEffect, useRef, type PointerEvent } from 'react'
import { ArrowDown, ArrowUpRight, BrainCircuit, Code2, Layers3, Sparkles } from 'lucide-react'
import FounderFaceParticles from './FounderFaceParticles'
import './FounderPage.css'

type FounderPageProps = {
  onHome: () => void
}

const interests = [
  { label: 'Artificial Intelligence', icon: BrainCircuit },
  { label: 'Machine Learning', icon: Sparkles },
  { label: 'Web Development', icon: Code2 },
  { label: 'Cybersecurity', icon: Layers3 },
  { label: 'Data Structures & Algorithms', icon: ArrowUpRight },
  { label: '3D Animation · Blender', icon: Layers3 },
]

export default function FounderPage({ onHome }: FounderPageProps) {
  const pageRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const previousTitle = document.title
    document.title = 'Meet the Founder | ProfitPilot AI'
    window.scrollTo(0, 0)

    const elements = pageRef.current?.querySelectorAll<HTMLElement>('[data-reveal]')
    if (!elements) return () => { document.title = previousTitle }

    if (!('IntersectionObserver' in window)) {
      elements.forEach((element) => element.classList.add('is-visible'))
      return () => { document.title = previousTitle }
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible')
          observer.unobserve(entry.target)
        }
      })
    }, { threshold: 0.16, rootMargin: '0px 0px -24px 0px' })

    elements.forEach((element) => observer.observe(element))
    return () => {
      observer.disconnect()
      document.title = previousTitle
    }
  }, [])

  const moveAmbientLight = (event: PointerEvent<HTMLElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - bounds.left) / bounds.width) * 100
    const y = ((event.clientY - bounds.top) / bounds.height) * 100
    event.currentTarget.style.setProperty('--pointer-x', `${x}%`)
    event.currentTarget.style.setProperty('--pointer-y', `${y}%`)
  }

  return (
    <main ref={pageRef} className="founder-page" onPointerMove={moveAmbientLight}>
      <div className="founder-atmosphere" aria-hidden="true">
        <span className="founder-particle founder-particle--one" />
        <span className="founder-particle founder-particle--two" />
        <span className="founder-particle founder-particle--three" />
        <span className="founder-particle founder-particle--four" />
        <span className="founder-particle founder-particle--five" />
        <span className="founder-particle founder-particle--six" />
        <span className="founder-particle founder-particle--seven" />
      </div>

      <header className="founder-header">
        <button className="founder-brand" onClick={onHome} aria-label="Return to ProfitPilot AI home">
          <span className="founder-brand-mark"><span /></span>
          <span>PROFITPILOT <b>AI</b></span>
        </button>
        <nav className="founder-nav" aria-label="Founder page navigation">
          <a href="#story">The story</a>
          <a href="#interests">Areas of interest</a>
          <button onClick={onHome}>Back to home <ArrowUpRight size={14} /></button>
        </nav>
      </header>

      <section className="founder-hero">
        <div className="founder-hero-copy">
          <p className="founder-eyebrow founder-reveal" data-reveal>
            <span className="founder-eyebrow-line" />
            FOUNDER · PROFITPILOT AI
          </p>
          <h1 className="founder-title founder-reveal founder-reveal-delay-1" data-reveal>
            Akshith Reddy
            <span>Varanganti<span className="founder-title-period">.</span></span>
          </h1>
          <p className="founder-role founder-reveal founder-reveal-delay-2" data-reveal>
            Founder <span>/</span> Aspiring AI/ML Engineer
          </p>
          <p className="founder-intro founder-reveal founder-reveal-delay-3" data-reveal>
            A computer science student exploring the space where intelligent technology,
            creative thinking, and real-world problem-solving meet.
          </p>
          <a className="founder-scroll-link founder-reveal founder-reveal-delay-3" href="#story" data-reveal>
            Discover the story <ArrowDown size={15} />
          </a>
        </div>

        <div className="founder-portrait-wrap founder-reveal founder-reveal-delay-2" data-reveal>
          <div className="founder-orbit founder-orbit--outer" />
          <div className="founder-orbit founder-orbit--inner" />
          <figure className="founder-portrait">
            <img
              className="founder-portrait-source"
              src="/founder-photo.jpeg"
              alt="Photo of Akshith Reddy Varanganti"
              onError={(event) => { event.currentTarget.src = '/founder-placeholder.svg' }}
            />
            <div className="founder-face-aura" aria-hidden="true" />
            <FounderFaceParticles />
            <div className="founder-portrait-sheen" />
            <figcaption>
              <span>THE BUILDER</span>
              <span>01 — FOUNDER</span>
            </figcaption>
          </figure>
          <span className="founder-coordinate founder-coordinate--top">17° 23' N<br />78° 29' E</span>
          <span className="founder-coordinate founder-coordinate--bottom">LEARNING IN PUBLIC · 2026</span>
        </div>

        <div className="founder-hero-index" aria-hidden="true">
          <span>01</span><i /><span>04</span>
        </div>
      </section>

      <section className="founder-story" id="story">
        <div className="founder-section-label founder-reveal" data-reveal>
          <span>01</span><span>THE STORY</span>
        </div>
        <div className="founder-story-content">
          <h2 className="founder-section-title founder-reveal" data-reveal>
            Curiosity is where<br />every build begins.
          </h2>
          <div className="founder-story-copy founder-reveal founder-reveal-delay-1" data-reveal>
            <p>
              Akshith is a Computer Science and Engineering student specializing in Artificial
              Intelligence and Machine Learning. He is passionate about building innovative
              digital experiences that combine technology, creativity, and real-world
              problem-solving.
            </p>
            <p>
              He believes that great ideas are built through continuous learning,
              experimentation, and the courage to turn imagination into reality.
            </p>
            <p>
              His vision is to create intelligent, impactful solutions that make technology
              more accessible, meaningful, and powerful.
            </p>
          </div>
        </div>
      </section>

      <section className="founder-interests" id="interests">
        <div className="founder-interests-heading founder-reveal" data-reveal>
          <div className="founder-section-label"><span>02</span><span>WHAT I EXPLORE</span></div>
          <h2 className="founder-section-title">Ideas across disciplines.<br />Built into something real.</h2>
        </div>
        <div className="founder-interest-grid">
          {interests.map(({ label, icon: Icon }, index) => (
            <div
              className={`founder-interest founder-reveal founder-reveal-delay-${index % 3 + 1}`}
              data-reveal
              key={label}
            >
              <Icon size={18} strokeWidth={1.6} />
              <span>{label}</span>
              <ArrowUpRight size={14} className="founder-interest-arrow" />
            </div>
          ))}
        </div>
      </section>

      <section className="founder-mantra">
        <div className="founder-mantra-glow" aria-hidden="true" />
        <div className="founder-section-label founder-reveal" data-reveal>
          <span>03</span><span>THE PROCESS</span>
        </div>
        <p className="founder-mantra-text founder-reveal founder-reveal-delay-1" data-reveal>
          Think<span>.</span> Build<span>.</span> Break<span>.</span><br />
          Rebuild<span>.</span> Become<span>.</span>
        </p>
        <p className="founder-mantra-caption founder-reveal founder-reveal-delay-2" data-reveal>
          Stay curious. Keep making. Get better with every iteration.
        </p>
      </section>

      <footer className="founder-footer">
        <span>AKSHITH REDDY VARANGANTI <i>·</i> PROFITPILOT AI</span>
        <button onClick={onHome}>Back to ProfitPilot <ArrowUpRight size={14} /></button>
      </footer>
    </main>
  )
}
