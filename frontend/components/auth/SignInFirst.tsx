import Link from 'next/link';
import { Button } from '@/components/ui/button';

/**
 * For a good link to an address more than one account is waiting on. Which one
 * the reader means is only known from the account they are signed in to.
 */
export function SignInFirst() {
  return (
    <>
      <h1 className="text-3xl font-black tracking-tight text-fg">
        Sign in first
      </h1>
      <p className="max-w-sm text-sm leading-relaxed text-fg/50">
        More than one account is using this address. Sign in here to the one you
        want to keep, then open the link in the email again.
      </p>
      <Link href="/signin?mode=login">
        <Button variant="spotify" className="!rounded-full px-8">
          Sign in
        </Button>
      </Link>
    </>
  );
}
