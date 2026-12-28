import { and, eq, inArray } from 'drizzle-orm';
import type { JumperDb } from '../db/database';
import { products, trackingLinks } from '../db/schema';
import type { FinancialStatus, TrackingLink } from '../domain/types';
import type { FinancialService } from './financial-service';
import type { MarketplaceService } from './marketplace-service';

const statusOf = (value: string): FinancialStatus =>
  value === 'COMPLETED'
    ? 'CONFIRMED'
    : value === 'CANCELLED'
      ? 'CANCELLED'
      : value === 'REFUNDED'
        ? 'REFUNDED'
        : 'PENDING';

export class ConversionSyncService {
  constructor(
    private readonly db: JumperDb,
    private readonly marketplace: MarketplaceService,
    private readonly financial: FinancialService,
  ) {}

  async sync(profileId: string, from: Date, to: Date) {
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from >= to) {
      throw new Error('Período de conversões inválido.');
    }
    if (to.getTime() - from.getTime() > 93 * 24 * 60 * 60 * 1000) {
      throw new Error('A sincronização aceita no máximo 93 dias por execução.');
    }

    const conversions = await this.marketplace.conversionReport(profileId, from, to);
    const links = (await this.db
      .select()
      .from(trackingLinks)
      .where(eq(trackingLinks.profileId, profileId))) as TrackingLink[];
    const itemIds = [
      ...new Set(conversions.flatMap((conversion) => conversion.orders.flatMap((order) => order.itemIds))),
    ];
    const known = itemIds.length
      ? await this.db
          .select({ id: products.id, externalId: products.externalId })
          .from(products)
          .where(and(eq(products.profileId, profileId), inArray(products.externalId, itemIds)))
      : [];
    const productByExternal = new Map(known.map((item) => [item.externalId, item.id]));
    let created = 0;
    let updated = 0;
    let orders = 0;

    for (const conversion of conversions) {
      for (const order of conversion.orders) {
        orders += 1;
        const link = links.find((candidate) =>
          candidate.subIds.some((subId) => conversion.utmContent.includes(subId)),
        );
        const productId = order.itemIds.map((id) => productByExternal.get(id)).find(Boolean) ?? null;
        const campaignId = link?.campaignId ?? null;
        const status = statusOf(order.status);
        const commission =
          order.commission !== 0 || conversion.orders.length !== 1
            ? order.commission
            : conversion.totalCommission;
        const common = {
          currency: 'BRL',
          campaignId,
          productId,
          trackingLinkId: link?.id ?? null,
          provider: 'shopee',
          orderId: order.orderId,
          status,
          occurredAt: conversion.purchaseTime,
          metadata: {
            conversionId: conversion.conversionId,
            orderStatus: order.status,
            utmContent: conversion.utmContent,
            itemIds: order.itemIds,
          },
        };
        const sale = await this.financial.create(profileId, {
          ...common,
          kind: 'SALE',
          externalId: `${conversion.conversionId}:${order.orderId}:sale`,
          amount: order.grossAmount,
          grossAmount: order.grossAmount,
        });
        if (sale.action === 'created') created += 1;
        else updated += 1;
        const earned = await this.financial.create(profileId, {
          ...common,
          kind: 'COMMISSION',
          externalId: `${conversion.conversionId}:${order.orderId}:commission`,
          amount: commission,
          commissionAmount: commission,
        });
        if (earned.action === 'created') created += 1;
        else updated += 1;
      }
    }

    return {
      conversions: conversions.length,
      orders,
      created,
      updated,
      from: from.toISOString(),
      to: to.toISOString(),
    };
  }
}
