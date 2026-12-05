import { Button } from '@/ui/components/button';

/** Design-system gallery (open the app with ?ui). Every core component, with its states. */
export function Gallery() {
  return (
    <div className="min-h-full bg-background p-8 text-foreground">
      <h1 className="mb-1 text-xl font-semibold">Buildroom UI</h1>
      <p className="mb-8 text-sm text-muted-foreground">Core components and their states. Tokens live in <code>src/ui/tokens.css</code>.</p>
      <GallerySection title="Button">
        <Button>Primary</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="ghost">Ghost</Button>
        <Button disabled>Disabled</Button>
      </GallerySection>
    </div>
  );
}

function GallerySection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </section>
  );
}
