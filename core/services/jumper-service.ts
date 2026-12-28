import { and, desc, eq, ne } from 'drizzle-orm';
import type { JumperDb } from '../db/database';
import { campaigns, clicks, contents, products, trackingLinks } from '../db/schema';
import type { Campaign, ContentItem, DashboardSnapshot, Product } from '../domain/types';
import type { FinancialService } from './financial-service';
import type { HealthService } from './health-service';
import type { ProfileService } from './profile-service';

const now = () => new Date().toISOString();

export class JumperService {
  constructor(
    private readonly db: JumperDb,
    private readonly profiles: ProfileService,
    private readonly financial: FinancialService,
    private readonly systemHealth: HealthService,
  ) {}

  async dashboard(): Promise<DashboardSnapshot> {
    const profile = await this.profiles.active();
    if (!profile) throw new Error('Nenhum perfil ativo.');
    const profileId = profile.id;

    const [ps, cs, allReviews, analytics, profileLinks, allClicks, health] = await Promise.all([
      this.db
        .select()
        .from(products)
        .where(and(eq(products.profileId, profileId), ne(products.source, 'mock'), ne(products.source, 'demo')))
        .orderBy(desc(products.createdAt)),
      this.db
        .select()
        .from(campaigns)
        .where(and(eq(campaigns.profileId, profileId), ne(campaigns.source, 'demo')))
        .orderBy(desc(campaigns.createdAt)),
      this.db
        .select()
        .from(contents)
        .where(and(eq(contents.profileId, profileId), eq(contents.status, 'REVIEW'), ne(contents.source, 'demo')))
        .orderBy(desc(contents.createdAt)),
      this.financial.analytics(profileId),
      this.db.select({ id: trackingLinks.id }).from(trackingLinks).where(eq(trackingLinks.profileId, profileId)),
      this.db.select().from(clicks),
      this.systemHealth.checkAll(profileId),
    ]);

    const campaignIds = new Set(cs.map((campaign) => campaign.id));
    const reviews = allReviews.filter((review) => campaignIds.has(review.campaignId));
    const linkIds = new Set(profileLinks.map((link) => link.id));
    const humanClicks = allClicks.filter((click) => linkIds.has(click.linkId) && !click.isBot).length;

    return {
      revenue: analytics.confirmedCommissions,
      costs: analytics.costs,
      profit: analytics.profit,
      clicks: humanClicks,
      conversions: analytics.orders,
      pendingReviews: reviews.length,
      activeCampaigns: cs.filter((campaign) => campaign.status === 'RUNNING').length,
      products: ps as Product[],
      campaigns: cs as Campaign[],
      reviews: reviews as ContentItem[],
      health,
      analytics,
      generatedAt: now(),
      profile: { name: profile.name, mode: profile.mode },
    };
  }
}
