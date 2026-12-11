import type { AssetFilter } from '@oceanprotocol/lib'

export enum SortDirectionOptions {
  Ascending = 'asc',
  Descending = 'desc'
}

export enum SortTermOptions {
  Created = 'indexedMetadata.event.block',
  Relevance = '_score',
  Orders = 'indexedMetadata.stats.orders',
  Price = 'indexedMetadata.stats.prices.price.keyword',
  TokenSymbol = 'indexedMetadata.stats.symbol.keyword'
}

// Note: could not figure out how to get `enum` to be ambiant
// as final compiled js won't have it then.
// Only export/import works for that, so this file is NOT .d.ts file ending
// and gets imported in components.

export enum FilterOptions {
  AccessType = 'accessType',
  ServiceType = 'serviceType'
}

export enum FilterByTypeOptions {
  Data = 'dataset',
  Algorithm = 'algorithm'
}

export enum FilterByAccessOptions {
  Download = 'access',
  Compute = 'compute'
}

export enum FilterByPriceOptions {
  Free = 'dispenser',
  Paid = 'fixedrate'
}

export enum FilterByTimeOptions {
  Last3Months = `${1000 * 60 * 60 * 24 * 30 * 3}`,
  Last6Months = `${1000 * 60 * 60 * 24 * 30 * 6}`,
  LastYear = `${1000 * 60 * 60 * 24 * 365}`
}

declare global {
  interface SortOptions {
    sortBy: SortTermOptions
    sortDirection?: SortDirectionOptions
  }

  type Filters = FilterByTypeOptions | FilterByAccessOptions

  // A DDO search of the node (ocean.js `query`, type `assets`): typed filters, a sort
  // key and a page. See the "DDO search" section of the ocean-node docs/database.md
  interface AssetQuery {
    type?: 'assets'
    filter: AssetFilter
    sort?: {
      by: 'created' | 'orders' | 'price' | 'tokenSymbol' | 'relevance'
      order?: 'asc' | 'desc'
    }
    // starts at 1; page x size is 10000 at most
    page: number
    size: number
  }
}
