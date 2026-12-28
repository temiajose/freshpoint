import { useEffect, useState } from 'react'
import { imageUrl } from '../lib/assets'
import type { SiteAnnouncementSlide } from '../lib/site-content'

type Props = {
  slides: SiteAnnouncementSlide[]
  /** Seconds each slide stays visible. */
  interval?: number
}

export function AnnouncementSlider({ slides, interval = 10 }: Props) {
  const items = slides.filter((slide) => slide.image.trim() || slide.caption.trim())
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (index >= items.length) setIndex(0)
  }, [index, items.length])

  useEffect(() => {
    if (paused || items.length <= 1) return
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % items.length)
    }, interval * 1000)
    return () => window.clearInterval(timer)
  }, [paused, items.length, interval])

  if (!items.length) return null

  const go = (next: number) => setIndex((next + items.length) % items.length)

  return (
    <section
      className="announcement-slider"
      aria-label="Announcements"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div className="announcement-slider__viewport">
        <div
          className="announcement-slider__track"
          style={{ transform: `translateX(-${index * 100}%)` }}
        >
          {items.map((slide, slideIndex) => {
            const src = imageUrl(slide.image)
            return (
              <figure className="announcement-slider__slide" key={`${slide.image}-${slideIndex}`}>
                <div className="announcement-slider__media">
                  {src ? (
                    <img src={src} alt={slide.caption || 'Announcement'} loading={slideIndex === 0 ? 'eager' : 'lazy'} />
                  ) : (
                    <div className="announcement-slider__placeholder" aria-hidden="true" />
                  )}
                </div>
                {slide.caption.trim() ? (
                  <figcaption className="announcement-slider__caption">
                    <span>{slide.caption}</span>
                  </figcaption>
                ) : null}
              </figure>
            )
          })}
        </div>
      </div>

      {items.length > 1 ? (
        <div className="announcement-slider__controls">
          <button type="button" className="announcement-slider__nav" onClick={() => go(index - 1)} aria-label="Previous announcement">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <div className="announcement-slider__dots" aria-label="Slide position">
            {items.map((_, dotIndex) => (
              <button
                key={dotIndex}
                type="button"
                className={`announcement-slider__dot${dotIndex === index ? ' announcement-slider__dot--active' : ''}`}
                onClick={() => setIndex(dotIndex)}
                aria-label={`Go to announcement ${dotIndex + 1}`}
                aria-current={dotIndex === index ? 'true' : undefined}
              />
            ))}
          </div>
          <button type="button" className="announcement-slider__nav" onClick={() => go(index + 1)} aria-label="Next announcement">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
          </button>
        </div>
      ) : null}
    </section>
  )
}
