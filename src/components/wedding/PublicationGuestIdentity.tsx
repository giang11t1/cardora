"use client";

import { createContext, useContext } from "react";

type PublicationGuestIdentity = {
  publicationId?: string;
  independentPublication: boolean;
};

const PublicationGuestIdentityContext = createContext<PublicationGuestIdentity>({
  independentPublication: false,
});

export function PublicationGuestIdentityProvider({
  publicationId,
  independentPublication,
  children,
}: PublicationGuestIdentity & { children: React.ReactNode }) {
  return <PublicationGuestIdentityContext.Provider value={{ publicationId, independentPublication }}>
    {children}
  </PublicationGuestIdentityContext.Provider>;
}

export function usePublicationGuestIdentity() {
  return useContext(PublicationGuestIdentityContext);
}
