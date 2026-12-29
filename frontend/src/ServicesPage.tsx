import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  CarouselCounter,
  CarouselDots,
} from '@animate-ui/react/primitives/carousel'
import useCarousel from '@animate-ui/react/primitives/carousel'
import { Link } from 'react-router-dom'
import './ServicesPage.css'

type Plan = {
  id: string
  name: string
  subtitle: string
  price: string
  billing: string
  bestFor: string
  features: string[]
  recommended?: boolean
}

const plans: Plan[] = [
  {
    id: 'starter',
    name: 'Starter',
    subtitle: 'A polished place to start your online presence.',
    price: '₹1,999',
    billing: 'one-time',
    bestFor: 'Portfolio or landing page',
    features: [
      'Responsive website',
      'Contact form integration',
      'Basic SEO setup',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    subtitle: 'A complete application with the core pieces in place.',
    price: '₹4,999',
    billing: 'one-time',
    bestFor: 'Full-stack web application',
    features: [
      'Authentication',
      'Admin and user dashboards',
      'MongoDB or SQL integration',
      'Live deployment',
    ],
    recommended: true,
  },
  {
    id: 'ai-addon',
    name: 'AI add-on',
    subtitle: 'Ongoing help with AI integrations and automation.',
    price: '₹999',
    billing: 'per month',
    bestFor: 'AI and ongoing support',
    features: [
      'Monthly maintenance and support',
      'LLM/RAG chatbot integration or n8n workflow automation',
    ],
  },
]

type CheckoutResult = { url?: string; error?: string }
type SessionResult = {
  serviceName?: string
  paymentStatus?: string
  isSubscription?: boolean
  error?: string
}

function getError(result: CheckoutResult | SessionResult, fallback: string) {
  return typeof result.error === 'string' ? result.error : fallback
}

export default function ServicesPage({ onLogin }: { onLogin: () => void }) {
  const [isCompact, setIsCompact] = useState(false)
  const [carouselRef, carouselApi] = useCarousel({
    loop: true,
    align: 'center',
    scale: isCompact ? 0.96 : 0.8,
    visible: isCompact ? 1 : 3,
  })
  const [status, setStatus] = useState('')
  const [pendingPlan, setPendingPlan] = useState<string | null>(null)
  const [manageSessionId, setManageSessionId] = useState<string | null>(null)
  const [managingSubscription, setManagingSubscription] = useState(false)

  useEffect(() => {
    const updateLayout = () => setIsCompact(window.innerWidth <= 860)
    updateLayout()
    window.addEventListener('resize', updateLayout)
    return () => window.removeEventListener('resize', updateLayout)
  }, [])

  useEffect(() => {
    carouselApi?.scrollTo(1, true)
  }, [carouselApi])

  useEffect(() => {
    const query = new URLSearchParams(window.location.search)
    if (query.get('checkout') === 'cancelled') {
      setStatus('Checkout was cancelled. No payment was completed.')
      return
    }

    if (query.get('checkout') !== 'success') return
    const sessionId = query.get('session_id')
    if (!sessionId) {
      setStatus('Checkout returned without a session reference. Please contact me before trying again.')
      return
    }

    let active = true
    setStatus('Checking your payment with Stripe…')
    fetch(`/api/billing/checkout-session/${encodeURIComponent(sessionId)}`)
      .then(async (response) => {
        const result = await response.json() as SessionResult
        if (!response.ok) throw new Error(getError(result, 'Could not verify the payment.'))
        if (!active) return
        if (result.paymentStatus === 'paid') {
          setStatus(`Payment confirmed for ${result.serviceName}. Thank you — I’ll follow up using the email from checkout.`)
          if (result.isSubscription) setManageSessionId(sessionId)
        } else {
          setStatus('Stripe has not confirmed this payment yet. Please wait a moment before trying again.')
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setStatus(error instanceof Error ? error.message : 'Could not verify the payment. Please try again later.')
        }
      })

    return () => { active = false }
  }, [])

  async function startCheckout(serviceId: string) {
    setPendingPlan(serviceId)
    setStatus('')
    try {
      const response = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceId }),
      })
      const result = await response.json() as CheckoutResult
      if (!response.ok) throw new Error(getError(result, 'Could not start checkout.'))
      if (!result.url) throw new Error('Stripe did not return a checkout destination.')
      const checkoutUrl = new URL(result.url)
      if (checkoutUrl.protocol !== 'https:' || checkoutUrl.hostname !== 'checkout.stripe.com') {
        throw new Error('Stripe returned an invalid checkout destination.')
      }
      window.location.assign(checkoutUrl.toString())
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not start checkout. Please try again.')
      setPendingPlan(null)
    }
  }

  async function manageSubscription() {
    if (!manageSessionId) return
    setManagingSubscription(true)
    try {
      const response = await fetch('/api/billing/portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: manageSessionId }),
      })
      const result = await response.json() as CheckoutResult
      if (!response.ok) throw new Error(getError(result, 'Could not open subscription management.'))
      if (!result.url) throw new Error('Stripe did not return a subscription-management destination.')
      const portalUrl = new URL(result.url)
      if (portalUrl.protocol !== 'https:' || portalUrl.hostname !== 'billing.stripe.com') {
        throw new Error('Stripe returned an invalid subscription-management destination.')
      }
      window.location.assign(portalUrl.toString())
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not open subscription management.')
      setManagingSubscription(false)
    }
  }

  return (
    <div className="services-page">
      <header className="services-topbar">
        <Link className="services-brand" to="/" aria-label="ProfitPilot AI home">
          <span className="services-brand-mark" aria-hidden="true">A</span>
          <span>AKSHITH · SERVICES</span>
        </Link>
        <nav className="services-navigation" aria-label="Site navigation">
          <Link to="/founder">Founder</Link>
          <Link to="/">Home</Link>
          <button type="button" onClick={onLogin}>Log in</button>
        </nav>
      </header>

      <main className="services-main" id="offers">
        <header className="services-heading">
          <p className="services-eyebrow">SERVICES / PRICING</p>
          <h1>So, what does it cost?</h1>
          <p>Pick the right starting point for your project. Clear pricing, practical deliverables, and secure Stripe-hosted checkout.</p>
        </header>

        <section className="services-carousel" data-slot="carousel" aria-label="Development service pricing">
          <button
            className="carousel-arrow carousel-previous"
            data-slot="carousel-previous"
            type="button"
            aria-label="Previous service"
            onClick={() => carouselApi?.scrollPrev()}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <button
            className="carousel-arrow carousel-next"
            data-slot="carousel-next"
            type="button"
            aria-label="Next service"
            onClick={() => carouselApi?.scrollNext()}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>

          <div className="services-carousel-viewport" ref={carouselRef}>
            <div className="services-carousel-track">
              {plans.map((plan) => (
                <article className="services-carousel-slide" key={plan.id}>
                  <div className={`service-plan${plan.recommended ? ' service-plan-recommended' : ''}`}>
                    {plan.recommended && <p className="service-recommendation">RECOMMENDED</p>}
                    <p className="service-plan-kicker">{plan.name.toUpperCase()}</p>
                    <h2>{plan.bestFor}</h2>
                    <p className="service-plan-subtitle">{plan.subtitle}</p>
                    <p className="service-price">
                      <strong>{plan.price}</strong>
                      <span>{plan.billing}</span>
                    </p>
                    <button
                      className="service-buy-button"
                      type="button"
                      disabled={pendingPlan !== null}
                      onClick={() => startCheckout(plan.id)}
                    >
                      {pendingPlan === plan.id ? 'Connecting to Stripe…' : plan.id === 'ai-addon' ? 'Subscribe' : 'Buy now'}
                      <span aria-hidden="true">↗</span>
                    </button>
                    <div className="service-includes">
                      <h3>What’s included</h3>
                      <ul>
                        {plan.features.map((feature) => <li key={feature}>{feature}</li>)}
                      </ul>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>

          <div className="services-carousel-footer">
            <CarouselDots className="services-carousel-dots" />
            <CarouselCounter
              className="services-carousel-counter"
              format={(current, count) => <>{current} <span>/ {String(count).padStart(2, '0')}</span></>}
            />
          </div>
        </section>

        <p className="services-payment-note">Stripe-hosted checkout · Cards and UPI appear when enabled and eligible. UPI is INR-only and requires an eligible Stripe business location; card acceptance can vary by account and customer location.</p>
        <p className="services-status" role="status" aria-live="polite">{status}</p>
        {manageSessionId && (
          <button
            className="service-buy-button manage-subscription"
            type="button"
            disabled={managingSubscription}
            onClick={manageSubscription}
          >
            {managingSubscription ? 'Opening subscription management…' : 'Manage or cancel monthly add-on'}
            <span aria-hidden="true">↗</span>
          </button>
        )}
        <p className="services-contact">Need to discuss scope first? <a href="https://www.linkedin.com/in/akshithreddyvaranganti" target="_blank" rel="noopener noreferrer">Message me on LinkedIn ↗</a></p>
      </main>
    </div>
  )
}
