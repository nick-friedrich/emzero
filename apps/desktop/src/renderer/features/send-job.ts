import type { MailSendJob, MailSendQueueResult } from '../../shared/accounts';

/**
 * Queues a message and reports its outcome once. Listening starts before the send is
 * dispatched because delivery can finish before the queue acknowledgement arrives.
 */
export async function queueAndTrackSend(
  queue: () => Promise<MailSendQueueResult>,
  onSent: (job: MailSendJob) => void,
): Promise<MailSendQueueResult> {
  let jobId: string | undefined;
  const early = new Map<string, MailSendJob>();
  const finish = (job: MailSendJob) => {
    stopListening();
    if (job.state === 'sent') onSent(job);
  };
  const stopListening = window.emzero.messages.onSendJob((job) => {
    if (job.state !== 'sent' && job.state !== 'failed') return;
    if (jobId === undefined) early.set(job.jobId, job);
    else if (job.jobId === jobId) finish(job);
  });
  try {
    const result = await queue();
    if (!result.ok || !result.jobId) {
      stopListening();
      return result;
    }
    jobId = result.jobId;
    const finishedEarly = early.get(jobId);
    if (finishedEarly) finish(finishedEarly);
    return result;
  } catch (error) {
    stopListening();
    throw error;
  }
}
