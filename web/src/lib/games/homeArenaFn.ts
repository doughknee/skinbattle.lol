import { createServerFn } from '@tanstack/react-start'
import type { HomeState } from './types'

interface FeaturedSkin {
  skinId: string
  slug: string
  championId: string
  championSlug: string
  championName: string
  splashUrl: string
  rating: number | null
}

export interface HomeShowdown extends FeaturedSkin {
  skinName: string
  rank: number | null
  totalSkins: number
}

export interface HomeSpotlight extends FeaturedSkin {
  name: string
  battles: number
}

export interface HomeArenaState {
  showdowns: HomeShowdown[]
  spotlight: HomeSpotlight | null
  arcadeArt: Record<'splashdle' | 'tierDrop' | 'chromaVision' | 'pricePoint', string>
  community: HomeState['community']
}

export const fetchHomeArena = createServerFn({ method: 'GET' }).handler(
  async (): Promise<HomeArenaState> => {
    const { homeArenaState } = await import('./server/home')
    return homeArenaState()
  },
)
