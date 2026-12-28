import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { OpenAiSpeechAdapter } from '../adapters/openai-speech';
import type { JumperDb } from '../db/database';
import { auditLogs, contents, mediaAssets } from '../db/schema';
import type { ContentItem, MediaAsset } from '../domain/types';
import type { CredentialService } from './credential-service';
import type { BudgetService } from './budget-service';

export interface VideoRenderInput {
  hook: string;
  cta: string;
  disclosure: string;
  outputPath: string;
  durationMs: number;
  audioPath?: string;
  audioMimeType?: string;
}

export interface VideoRenderResult {
  filePath: string;
  mimeType: string;
  durationMs: number;
  bytes: number;
}

export interface VideoRenderer {
  render(input: VideoRenderInput): Promise<VideoRenderResult>;
}

const voiceSchema = z.object({
  voice: z
    .enum(['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse', 'marin', 'cedar'])
    .default('marin'),
  instructions: z
    .string()
    .trim()
    .max(1000)
    .default('Fale em português brasileiro, com tom natural, claro e amigável. Não imite uma pessoa real.'),
});
const xml = (value: string) =>
  value.replace(/[<>&"']/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char]!);

export class MediaService {
  constructor(
    private readonly db: JumperDb,
    private readonly credentials: CredentialService,
    private readonly mediaRoot: string,
    private readonly speechFactory = (key: string) => new OpenAiSpeechAdapter(key),
    private readonly videoRenderer?: VideoRenderer,
    private readonly budget?: BudgetService,
  ) {}

  async list(profileId: string, contentId?: string) {
    const where = contentId
      ? and(eq(mediaAssets.profileId, profileId), eq(mediaAssets.contentId, contentId))
      : eq(mediaAssets.profileId, profileId);
    return (await this.db.select().from(mediaAssets).where(where).orderBy(desc(mediaAssets.createdAt))) as MediaAsset[];
  }

  async generateVoice(profileId: string, contentId: string, raw: unknown = {}) {
    const config = voiceSchema.parse(raw);
    const content = await this.requireContent(profileId, contentId);
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const key = await this.credentials.readForAdapter(profileId, 'ai', 'api-key');
    if (!key) {
      const asset = {
        id,
        profileId,
        contentId,
        kind: 'VOICE' as const,
        adapter: 'openai-gpt-4o-mini-tts',
        status: 'WAITING_CREDENTIAL' as const,
        filePath: null,
        mimeType: null,
        durationMs: null,
        cost: 0,
        metadata: { voice: config.voice, aiGeneratedDisclosureRequired: true },
        error: 'Configure a credencial ai / api-key no cofre.',
        createdAt,
        updatedAt: createdAt,
      };
      await this.db.insert(mediaAssets).values(asset);
      return asset;
    }

    await this.budget?.assertCanSpend(profileId,content.campaignId);
    const outputPath = path.join(this.mediaRoot, profileId, contentId, `${id}.mp3`);
    try {
      const result = await this.speechFactory(key).synthesize({
        text: content.script.slice(0, 4096),
        voice: config.voice,
        instructions: config.instructions,
        outputPath,
      });
      const asset = {
        id,
        profileId,
        contentId,
        kind: 'VOICE' as const,
        adapter: 'openai-gpt-4o-mini-tts',
        status: 'READY' as const,
        filePath: result.filePath,
        mimeType: result.mimeType,
        durationMs: result.durationMs,
        cost: result.cost,
        metadata: {
          voice: config.voice,
          bytes: result.bytes,
          aiGeneratedDisclosureRequired: true,
          costPendingReconciliation: true,
        },
        error: null,
        createdAt,
        updatedAt: createdAt,
      };
      await this.db.transaction(async (transaction) => {
        await transaction.insert(mediaAssets).values(asset);
        if (!content.disclosure.includes('Voz gerada por IA')) {
          await transaction
            .update(contents)
            .set({ disclosure: `${content.disclosure} Voz gerada por IA.`, updatedAt: createdAt })
            .where(eq(contents.id, contentId));
        }
        await transaction.insert(auditLogs).values({
          id: randomUUID(),
          action: 'VOICE_GENERATED',
          entityType: 'media_asset',
          entityId: id,
          actorId: profileId,
          metadata: { profileId, contentId, adapter: asset.adapter },
          createdAt,
        });
      });
      return asset;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha na geração de voz';
      const asset = {
        id,
        profileId,
        contentId,
        kind: 'VOICE' as const,
        adapter: 'openai-gpt-4o-mini-tts',
        status: 'FAILED' as const,
        filePath: null,
        mimeType: null,
        durationMs: null,
        cost: 0,
        metadata: { voice: config.voice },
        error: message.slice(0, 1000),
        createdAt,
        updatedAt: createdAt,
      };
      await this.db.insert(mediaAssets).values(asset);
      throw error;
    }
  }

  async createVideoProject(profileId: string, contentId: string) {
    const content = await this.requireContent(profileId, contentId);
    const voice=(await this.db.select().from(mediaAssets).where(and(eq(mediaAssets.profileId,profileId),eq(mediaAssets.contentId,contentId),eq(mediaAssets.kind,'VOICE'),eq(mediaAssets.status,'READY'))).orderBy(desc(mediaAssets.createdAt)).limit(1))[0] as MediaAsset|undefined;
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const directory = path.join(this.mediaRoot, profileId, contentId, `video-${id}`);
    const svgPath = path.join(directory, 'storyboard.svg');
    const projectPath = path.join(directory, 'project.json');
    const videoPath = path.join(directory, 'video.webm');
    await fs.mkdir(directory, { recursive: true });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920"><rect width="1080" height="1920" fill="#17251d"/><rect x="72" y="120" width="936" height="1680" rx="48" fill="#f6f7f2"/><text x="120" y="310" font-family="Arial" font-size="58" font-weight="700" fill="#17251d">${xml(content.hook.slice(0, 80))}</text><text x="120" y="1480" font-family="Arial" font-size="40" fill="#315f24">${xml(content.cta.slice(0, 80))}</text><text x="120" y="1610" font-family="Arial" font-size="24" fill="#53605a">${xml(content.disclosure.slice(0, 140))}</text></svg>`;
    const project = {
      version: 2,
      format: 'vertical-9:16',
      width: 540,
      height: 960,
      durationMs: Math.max(5000,(voice?.durationMs??0)+500),
      contentId,
      script: content.script,
      caption: content.caption,
      storyboard: 'storyboard.svg',
      narration: voice?.filePath?path.basename(voice.filePath):null,
      renderStatus: this.videoRenderer ? 'RENDERING' : 'RENDERER_NOT_ATTACHED',
    };
    await fs.writeFile(svgPath, svg, 'utf8');
    await fs.writeFile(projectPath, JSON.stringify(project, null, 2), 'utf8');

    if (!this.videoRenderer) {
      const asset = {
        id,
        profileId,
        contentId,
        kind: 'VIDEO_PROJECT' as const,
        adapter: 'local-storyboard-v2',
        status: 'PROJECT_READY' as const,
        filePath: projectPath,
        mimeType: 'application/json',
        durationMs: null,
        cost: 0,
        metadata: { storyboardPath: svgPath, renderStatus: 'RENDERER_NOT_ATTACHED', format: '9:16' },
        error: null,
        createdAt,
        updatedAt: createdAt,
      };
      await this.db.insert(mediaAssets).values(asset);
      await this.audit(profileId, 'VIDEO_PROJECT_CREATED', id, { contentId, storyboardPath: svgPath });
      return asset;
    }

    try {
      const rendered = await this.videoRenderer.render({
        hook: content.hook,
        cta: content.cta,
        disclosure: content.disclosure,
        outputPath: videoPath,
        durationMs: project.durationMs,
        audioPath: voice?.filePath??undefined,
        audioMimeType: voice?.mimeType??undefined,
      });
      await fs.writeFile(
        projectPath,
        JSON.stringify({ ...project, renderStatus: 'READY', output: path.basename(rendered.filePath) }, null, 2),
        'utf8',
      );
      const asset = {
        id,
        profileId,
        contentId,
        kind: 'VIDEO' as const,
        adapter: 'electron-mediarecorder-v1',
        status: 'READY' as const,
        filePath: rendered.filePath,
        mimeType: rendered.mimeType,
        durationMs: rendered.durationMs,
        cost: 0,
        metadata: {
          bytes: rendered.bytes,
          storyboardPath: svgPath,
          projectPath,
          voiceAssetId: voice?.id??null,
          renderStatus: 'READY',
          format: '9:16',
        },
        error: null,
        createdAt,
        updatedAt: new Date().toISOString(),
      };
      await this.db.insert(mediaAssets).values(asset);
      await this.audit(profileId, 'VIDEO_RENDERED', id, { contentId, filePath: rendered.filePath });
      return asset;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao renderizar vídeo';
      await this.db.insert(mediaAssets).values({
        id,
        profileId,
        contentId,
        kind: 'VIDEO',
        adapter: 'electron-mediarecorder-v1',
        status: 'FAILED',
        filePath: projectPath,
        mimeType: 'application/json',
        durationMs: null,
        cost: 0,
        metadata: { storyboardPath: svgPath, projectPath, renderStatus: 'FAILED', format: '9:16' },
        error: message.slice(0, 1000),
        createdAt,
        updatedAt: new Date().toISOString(),
      });
      throw error;
    }
  }

  private async requireContent(profileId: string, id: string) {
    const value = (
      await this.db
        .select()
        .from(contents)
        .where(and(eq(contents.id, id), eq(contents.profileId, profileId)))
        .limit(1)
    )[0];
    if (!value) throw new Error('Conteúdo não encontrado neste perfil.');
    return value as ContentItem;
  }

  private async audit(profileId: string, action: string, id: string, metadata: Record<string, unknown>) {
    await this.db.insert(auditLogs).values({
      id: randomUUID(),
      action,
      entityType: 'media_asset',
      entityId: id,
      actorId: profileId,
      metadata: { ...metadata, profileId },
      createdAt: new Date().toISOString(),
    });
  }
}
