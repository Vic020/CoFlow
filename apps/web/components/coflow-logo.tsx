import Image from "next/image";
import { publicBasePath } from "@/lib/runtime";

/** Shared vector mark used by the sidebar and mobile navigation. */
export function CoFlowLogo() {
  return (
    <Image
      src={`${publicBasePath}/brand/coflow-logo.svg`}
      alt=""
      width={48}
      height={32}
      className="coflow-logo"
      unoptimized
    />
  );
}
