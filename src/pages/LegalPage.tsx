import { Link, useLocation } from 'react-router-dom'
import { useSiteSettings } from '../lib/site-content'

type Topic = {
  title: string
  body: string[]
}

const privacyTopics: Topic[] = [
  {
    title: 'Information you give us',
    body: [
      'When you create an account we store your name, username, email address, phone number and a password hash managed by Supabase Auth. You can add or change your phone number and delivery address in Account details at any time.',
      'When you place an order we store your name, delivery phone number, delivery address, chosen products, quantities, prices, order total and status so our team can prepare and deliver your order.',
      'If you add a profile photo, the browser resizes and re-encodes the image before upload. The resulting image is stored in Cloudflare R2 and its object key is saved to your account. You can remove the photo at any time.',
    ],
  },
  {
    title: 'Information collected automatically',
    body: [
      'We record app activity such as sessions, sign-ins, tab views, product searches, cart actions, checkout steps, order views, notification interactions and profile or support actions. These events are used for analytics and to improve the service.',
      'For each event our servers derive an approximate country, region and city from request headers, along with a general device and browser label. Raw IP addresses are not stored.',
      'If you grant notification permission, a push subscription token is stored on our server so we can send order and status updates. You can revoke this at any time in your browser or device notification settings.',
    ],
  },
  {
    title: 'How we use your information',
    body: [
      'We use your details to create and secure your account, take and deliver orders, send order-created and status-change notifications, answer support requests, prevent abuse through sign-in rate limiting, and understand how the app is used.',
      'We do not sell your personal information and we do not use it for targeted advertising.',
    ],
  },
  {
    title: 'Who we share it with',
    body: [
      'Trusted service providers process data on our behalf: Supabase for authentication and databases, Vercel for hosting and server-side functions, and Cloudflare R2 for uploaded images. Internal staff with the appropriate role can view orders and customer contact details to fulfil them.',
      'Contact support opens WhatsApp using the number configured by FreshPoint. Message contents are handled by WhatsApp according to its own privacy policy.',
    ],
  },
  {
    title: 'How long we keep it',
    body: [
      'Your shopping basket is kept on your device for 14 days and then cleared. Order records and audit events are retained for operational reporting and legal obligations. Push subscriptions are removed when notifications are disabled. Uploaded profile photos can be deleted by you at any time.',
    ],
  },
  {
    title: 'Your choices and rights',
    body: [
      'You can update your name, username, phone number and delivery address in Account details, remove your profile photo, and turn notifications off in your browser or device settings. To request access to, correction of, or deletion of your personal information, contact us using the details below.',
      'FreshPoint is not intended for children under 13. We do not knowingly collect information from them.',
    ],
  },
]

const safetyTopics: Topic[] = [
  {
    title: 'Personal information',
    body: [
      'We collect name, username, email address, phone number and delivery address to create accounts and fulfil orders. This information is required for orders and is accessible only to authorised FreshPoint staff and our service providers.',
    ],
  },
  {
    title: 'Photos',
    body: [
      'A profile photo is optional. If you add one, the image is resized in your browser, stored in Cloudflare R2 and shown on your account. You can remove it at any time.',
    ],
  },
  {
    title: 'Approximate location',
    body: [
      'We derive a coarse country, region and city from request headers for analytics. We do not request precise GPS location and we do not store raw IP addresses.',
    ],
  },
  {
    title: 'App activity and device information',
    body: [
      'We collect session, tab, cart, checkout, order-view and notification-interaction events, together with a general device and browser label, to measure usage and improve the app. These events are not tied to advertising identifiers.',
    ],
  },
  {
    title: 'Push notifications',
    body: [
      'Notification permission is optional. If you allow it, a push subscription token is stored on our server to deliver order and status updates. You can revoke permission at any time in device settings.',
    ],
  },
  {
    title: 'What we do not collect',
    body: [
      'We do not collect payment card details in the app, contacts, precise location, advertising IDs, or browsing history outside FreshPoint. We do not share data with advertisers and we do not sell it.',
    ],
  },
]

export function LegalPage() {
  const { pathname } = useLocation()
  const { settings } = useSiteSettings()
  const isPrivacy = pathname === '/privacy'
  const topics = isPrivacy ? privacyTopics : safetyTopics
  const title = isPrivacy ? 'Privacy Policy' : 'Data Safety'
  const whatsapp = `https://wa.me/${settings.contact.whatsapp.replace(/\D/g, '')}`

  return (
    <div className="legal-page">
      <section className="legal-hero">
        <div className="container">
          <p className="eyebrow">FreshPoint</p>
          <h1>{title}</h1>
          <p className="legal-lede">
            {isPrivacy
              ? 'How FreshPoint handles your personal information across our website and Android app.'
              : 'A plain-language summary of the data FreshPoint collects and why, for the Google Play data safety declaration.'}
          </p>
          <p className="legal-updated">Last updated: 28 November 2026</p>
          <nav className="legal-switch" aria-label="Legal documents">
            <Link to="/privacy" aria-current={isPrivacy ? 'page' : undefined}>Privacy Policy</Link>
            <Link to="/data-safety" aria-current={!isPrivacy ? 'page' : undefined}>Data Safety</Link>
          </nav>
        </div>
      </section>

      <div className="container legal-body">
        {topics.map((topic) => (
          <section className="legal-section" key={topic.title}>
            <h2>{topic.title}</h2>
            {topic.body.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </section>
        ))}

        {isPrivacy ? (
          <section className="legal-section">
            <h2>Security</h2>
            <p>All traffic to FreshPoint uses HTTPS. Account actions run through server-side functions, push subscriptions are kept server-only, and client-side sign-in attempts are rate limited. Uploaded images are checked and re-encoded before they are stored.</p>
          </section>
        ) : null}

        <section className="legal-section legal-contact">
          <h2>Contact us</h2>
          <p>
            Questions about this {title.toLowerCase()} or requests about your data can be sent to{' '}
            <a href={`mailto:${settings.contact.email}`}>{settings.contact.email}</a> or via WhatsApp at{' '}
            <a href={whatsapp} target="_blank" rel="noreferrer">{settings.contact.whatsapp}</a>.
          </p>
        </section>
      </div>
    </div>
  )
}
