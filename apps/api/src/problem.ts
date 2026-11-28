import type { ErrorRequestHandler, Response } from 'express';
import { WorkbookError } from '@bib/data';
import { ZipError } from '@bib/discovery';

/** RFC 9457 problem details. No stack traces are ever sent to the client. */
export class HttpProblem extends Error {
  constructor(
    readonly status: number,
    readonly title: string,
    readonly detail?: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(detail ?? title);
  }
}

export function sendProblem(res: Response, problem: HttpProblem): void {
  res
    .status(problem.status)
    .type('application/problem+json')
    .json({
      type: 'about:blank',
      title: problem.title,
      status: problem.status,
      ...(problem.detail === undefined ? {} : { detail: problem.detail }),
      ...problem.extra,
    });
}

interface BodyParserError {
  type: string;
  status: number;
}

function isBodyParserError(error: unknown): error is BodyParserError {
  return typeof error === 'object' && error !== null && 'type' in error && 'status' in error;
}

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (error instanceof HttpProblem) {
    sendProblem(res, error);
    return;
  }
  if (error instanceof WorkbookError) {
    sendProblem(
      res,
      new HttpProblem(400, 'Invalid workbook', 'The uploaded file failed validation.', {
        problems: error.problems,
      }),
    );
    return;
  }
  if (error instanceof ZipError) {
    sendProblem(res, new HttpProblem(400, 'Invalid repository upload', error.message));
    return;
  }
  if (isBodyParserError(error)) {
    if (error.type === 'entity.too.large') {
      sendProblem(
        res,
        new HttpProblem(
          413,
          'Payload too large',
          'The upload is larger than allowed (5 MB for spreadsheets, 100 MB for repository zips).',
        ),
      );
      return;
    }
    if (error.type === 'entity.parse.failed') {
      sendProblem(res, new HttpProblem(400, 'Malformed JSON'));
      return;
    }
  }
  // Unexpected: log it server-side for debugging; the client still gets no internals.
  console.error('Unhandled error', error);
  sendProblem(res, new HttpProblem(500, 'Internal error'));
};
