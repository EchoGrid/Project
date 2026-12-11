"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, LoaderCircle, LockKeyhole, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

export default function AuthForm({ mode }) {
  const router = useRouter();
  const isRegister = mode === "register";
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [trustDevice, setTrustDevice] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (isRegister && password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setIsLoading(true);

    const requestBody = challengeId
      ? { challengeId, code: otpCode, trustDevice }
      : isRegister
        ? { username, email, password }
        : { email, password };

    let deviceId = "";
    if (!isRegister) {
      deviceId = localStorage.getItem("deviceId") || "";
      if (!deviceId) {
        deviceId = window.crypto.randomUUID();
        localStorage.setItem("deviceId", deviceId);
      }
    }

    try {
      const endpoint = challengeId ? "verify-otp" : mode;
      const headers = { "Content-Type": "application/json" };
      if (deviceId) headers["X-Device-Id"] = deviceId;

      const response = await fetch(`${apiUrl}/auth/${endpoint}`, {
        method: "POST",
        headers,
        body: JSON.stringify(requestBody),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "The request could not be completed.");
      }

      if (result.challengeId) {
        setChallengeId(result.challengeId);
        setSuccess(result.message || "Enter the verification code sent to your email.");
        return;
      }

      if (!isRegister && result.token) {
        localStorage.setItem("token", result.token);
        if (result.theme) localStorage.setItem("theme", result.theme);
        router.push("/");
        return;
      }

      setSuccess(result.message || (isRegister ? "Registration successful." : "Login successful."));
    } catch (requestError) {
      setError(requestError.message || "Could not connect to the server. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <Card className="w-full max-w-md border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <CardHeader className="space-y-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-slate-900 text-white">
            {isRegister ? <UserRound size={21} /> : <LockKeyhole size={21} />}
          </div>
          <div className="space-y-1">
            <CardTitle className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              {isRegister ? "Create your account" : "Welcome back"}
            </CardTitle>
            <CardDescription className="text-sm text-slate-600 dark:text-slate-300">
              {isRegister
                ? "Enter your details to get started."
                : "Sign in with your email and password."}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={handleSubmit}>
            {isRegister && (
              <div className="space-y-2">
                <Label htmlFor="username">Name</Label>
                <Input
                  id="username"
                  name="username"
                  autoComplete="name"
                  placeholder="Your name"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  required
                />
              </div>
            )}

            {!challengeId && (
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </div>
            )}

            {!challengeId && (
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </div>
            )}

            {isRegister && (
              <div className="space-y-2">
                <Label htmlFor="confirm-password">Confirm password</Label>
                <Input
                  id="confirm-password"
                  name="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Enter your password again"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                />
              </div>
            )}

            {challengeId && (
              <div className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="otp-code">Email verification code</Label>
                  <Input
                    id="otp-code"
                    name="otp-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="6-digit code"
                    value={otpCode}
                    onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, ""))}
                    required
                  />
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={trustDevice}
                    onChange={(event) => setTrustDevice(event.target.checked)}
                  />
                  Trust this device for future sign-ins
                </label>
              </div>
            )}

            {error && (
              <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </p>
            )}
            {success && (
              <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">
                {success}
              </p>
            )}

            <Button className="w-full" type="submit" disabled={isLoading}>
              {isLoading ? (
                <>
                  <LoaderCircle className="animate-spin" size={16} />
                  {isRegister ? "Creating account..." : challengeId ? "Verifying..." : "Signing in..."}
                </>
              ) : (
                <>
                  {isRegister ? "Create account" : challengeId ? "Verify and sign in" : "Sign in"}
                  <ArrowRight size={16} />
                </>
              )}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-600 dark:text-slate-300">
            {isRegister ? "Already have an account?" : "New here?"}{" "}
            <Link
              className="font-medium text-slate-900 underline-offset-4 hover:underline dark:text-white"
              href={isRegister ? "/login" : "/register"}
            >
              {isRegister ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
