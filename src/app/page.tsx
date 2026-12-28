import { AuthGate } from "@/components/auth-gate";
import { PwaRegister } from "@/components/pwa-register";

export default function Home() {
  return (
    <>
      <AuthGate />
      <PwaRegister />
    </>
  );
}
