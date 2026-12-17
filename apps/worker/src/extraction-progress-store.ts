import { ExtractionJobStatus, type PrismaClient } from '@mytube-extract/db';

/** 진행률 저장에 필요한 Prisma client 표면. */
export type ExtractionProgressStoreClient = Pick<PrismaClient, 'extractionJob'>;

/** 처리 중인 요청의 추출 진행률을 저장한다. 늦게 도착한 저장은 이미 끝난 요청을 바꾸지 않는다. */
export async function saveExtractionProgress(
  client: ExtractionProgressStoreClient,
  jobId: string,
  progress: number | null,
) {
  await client.extractionJob.updateMany({
    data: { progress },
    where: { id: jobId, status: ExtractionJobStatus.processing },
  });
}
