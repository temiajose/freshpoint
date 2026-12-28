import { ProductCatalogue } from '../../components/ProductCatalogue'
import { useSiteSettings } from '../../lib/site-content'

export function ShopPage() {
  const { settings } = useSiteSettings()

  return (
    <div className="app-page">
      <header className="app-page__head shop-brand-head">
        <div>
          <h1 className="shop-brand-head__name">{settings.brand.appName}</h1>
          <p className="shop-brand-head__tagline">{settings.brand.tagline}</p>
        </div>
      </header>

      <ProductCatalogue />
    </div>
  )
}
