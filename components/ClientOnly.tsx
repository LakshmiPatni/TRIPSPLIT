'use client';

import React, { useSyncExternalStore } from 'react';

const emptySubscribe = () => () => {};

export default function ClientOnly({
  children,
  fallback = null,
}: {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  if (!isClient) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}
