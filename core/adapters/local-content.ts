import type { ContentAdapter } from './contracts';
import type { HealthResult } from '../domain/types';

const now = () => new Date().toISOString();

export class LocalContentAdapter implements ContentAdapter {
  readonly id = 'local-template-v1';

  async healthCheck(): Promise<HealthResult> {
    return {
      service: 'Conteúdo local',
      status: 'healthy',
      message: 'Templates verificáveis disponíveis.',
      checkedAt: now(),
    };
  }

  async generate({ product, campaign, template }: Parameters<ContentAdapter['generate']>[0]) {
    const price =
      product.price === null
        ? 'consulte o preço atual'
        : product.price.toLocaleString('pt-BR', {
            style: 'currency',
            currency: product.currency,
          });
    return {
      campaignId: campaign.id,
      productId: product.id,
      template,
      hook: 'Olha o que encontrei para facilitar sua rotina',
      script: `Este é ${product.title}. A oferta cadastrada está por ${price}. Confira os detalhes e a disponibilidade antes de comprar.`,
      caption: `${product.title}: confira preço e disponibilidade no link.`,
      cta: 'Veja a oferta atual',
      disclosure: 'Publicidade. Posso receber comissão por compras feitas pelo link.',
    };
  }
}
