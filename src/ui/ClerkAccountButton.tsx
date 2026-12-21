'use client';

import { UserButton } from '@clerk/nextjs';

export default function ClerkAccountButton() {
  return (
    <UserButton>
      <UserButton.MenuItems>
        <UserButton.Link href="/settings" label="Settings" labelIcon={<span aria-hidden="true">⚙</span>} />
      </UserButton.MenuItems>
    </UserButton>
  );
}
