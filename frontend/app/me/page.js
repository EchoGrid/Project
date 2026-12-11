"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export default function Dashboard() {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        async function getUser() {
            try {
                const token = localStorage.getItem("token");
                const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
                const response = await fetch(
                    `${apiUrl}/auth/me`,
                    {
                        method: "GET",
                        headers: {
                            "Authorization": `Bearer ${token}`
                        }
                    }
                );

                if (!response.ok) {
                    throw new Error("Failed to fetch user");
                }

                const data = await response.json();

                setUser(data);
                if (data.theme) {
                    localStorage.setItem("theme", data.theme);
                    document.documentElement.classList.toggle("dark", data.theme === "dark");
                }
            } catch (err) {
                setError(err.message);
            } finally {
                setLoading(false);
            }
        }

        getUser();
    }, []);

    if (loading) {
        return <div className="min-h-screen bg-white p-8 text-slate-900 dark:bg-slate-950 dark:text-white">Loading...</div>;
    }

    if (error) {
        return <div className="min-h-screen bg-white p-8 text-slate-900 dark:bg-slate-950 dark:text-white">{error}</div>;
    }

    return (
        <div className="min-h-screen bg-white p-8 text-slate-900 dark:bg-slate-950 dark:text-white">
            <h1>Welcome, {user.username}</h1>
            <p>Email: {user.email}</p>
            <Link href="/downloads" className="mt-5 inline-flex rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white">Open downloads</Link>
        </div>
    );
}
