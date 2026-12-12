import { createFileRoute, Link } from "@tanstack/react-router";
import * as stylex from "@stylexjs/stylex";
import { MotionConfig } from "motion/react";
import { lazy, Suspense, useEffect } from "react";
import { Header } from "@/components/layout/Header";
import { Hero } from "@/components/sections/Hero";
import { Footer } from "@/components/layout/Footer";
import {
  siteUrl,
  personalInfo,
  siteMetadata,
  socialUrls,
} from "@/components/Info";
import { buildSocialMeta, jsonLd } from "@/lib/seo";
import { scrollToHashTarget } from "@/lib/hash-scroll";

const Experience = lazy(() =>
  import("@/components/sections/Experience").then((module) => ({
    default: module.Experience,
  }))
);
const Education = lazy(() =>
  import("@/components/sections/Education").then((module) => ({
    default: module.Education,
  }))
);
const Bookshelf = lazy(() =>
  import("@/components/sections/Bookshelf").then((module) => ({
    default: module.Bookshelf,
  }))
);

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: siteMetadata.title },
      { name: "description", content: siteMetadata.description },
      { name: "author", content: personalInfo.name },
      ...buildSocialMeta({
        title: siteMetadata.title,
        description: siteMetadata.description,
        url: siteUrl,
        image: `${siteUrl}${personalInfo.profileImage}`,
        siteName: personalInfo.name,
        type: "website",
      }),
    ],
    links: [{ rel: "canonical", href: siteUrl }],
    scripts: [
      jsonLd({
        "@context": "https://schema.org",
        "@type": "Person",
        name: personalInfo.name,
        url: siteUrl,
        image: `${siteUrl}${personalInfo.profileImage}`,
        jobTitle: personalInfo.title,
        worksFor: {
          "@type": "Organization",
          name: "Netflix",
        },
        alumniOf: {
          "@type": "CollegeOrUniversity",
          name: "University of Michigan",
        },
        sameAs: [socialUrls.github, socialUrls.linkedin],
        knowsAbout: [
          "Operating Systems",
          "Distributed Systems",
          "Large Language Models",
          "Software Engineering",
        ],
      }),
    ],
  }),
  component: App,
});

function App() {
  useEffect(() => {
    const scrollToCurrentHash = () => {
      const hash = window.location.hash.slice(1);
      if (!hash) {
        return;
      }

      void scrollToHashTarget(hash);
    };

    scrollToCurrentHash();
    window.addEventListener("hashchange", scrollToCurrentHash);

    return () => {
      window.removeEventListener("hashchange", scrollToCurrentHash);
    };
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <Header />
      <main id="main-content" {...stylex.props(styles.main)}>
        <div {...stylex.props(styles.content)}>
          <Hero />
          <Suspense fallback={null}>
            <Experience />
          </Suspense>
          <Suspense fallback={null}>
            <Education />
          </Suspense>
          <section id="selected-work" {...stylex.props(styles.writing)}>
            <h2 {...stylex.props(styles.writingTitle)}>Selected work</h2>
            <Link to="/blog/$slug" params={{ slug: "your-inference-provider-sucks-at-caching" }} {...stylex.props(styles.project)}>
              Why the same coding session cost $0.13 on one provider and $2.30 on another
            </Link>
            <Link to="/blog/$slug" params={{ slug: "hops-pipeline-simulator" }} {...stylex.props(styles.project)}>
              HOPS — Simulating LLM training on mixed GPUs
            </Link>
          </section>
          <Suspense fallback={null}>
            <Bookshelf />
          </Suspense>
        </div>
      </main>
      <Footer />
    </MotionConfig>
  );
}

const styles = stylex.create({
  main: {
    minHeight: "100vh",
    padding: "8rem 1.5rem 4.5rem",
  },
  writing: {
    display: "grid",
    gap: "0.625rem",
    marginTop: "3.5rem",
    scrollMarginTop: "6rem",
    justifyItems: "start",
  },
  writingTitle: {
    fontSize: "15px",
    fontWeight: 600,
    letterSpacing: "-0.025em",
  },
  project: {
    fontSize: "14px",
    lineHeight: 1.5,
    color: { default: "var(--muted-foreground)", ":hover": "var(--foreground)" },
    textDecorationLine: "underline",
    textDecorationColor: { default: "var(--border)", ":hover": "currentColor" },
    textUnderlineOffset: "0.22em",
  },
  content: {
    maxWidth: "42rem",
    marginInline: "auto",
  },
});
