/**
 * What it is: friendly error page for the screens (the API keeps responding JSON).
 * Why it exists: instead of raw JSON in the browser, the user sees what happened and how to go back.
 * Used by: the errorHandler and the notFound of app.ts (for routes outside /api).
 */
import { Button } from '../components/Button.tsx';
import { useI18n } from '../useI18n.ts';

export interface ErrorPageProps {
  status: number;
  message: string;
}

/** Error message + way back. */
export function ErrorPage({ status, message }: ErrorPageProps) {
  const { t } = useI18n();
  return (
    <div class="m-stack m-error-page">
      <p class="m-eyebrow">{t.errors.eyebrow(status)}</p>
      <h1 class="m-page-title m-display">{t.errors.heading}</h1>
      <p>{message}</p>
      <Button href="/" variant="primary" track="error_back_home">
        {t.errors.backHome}
      </Button>
    </div>
  );
}
