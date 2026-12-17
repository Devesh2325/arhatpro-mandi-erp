import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';

const COUNT = 3;
const BLOG_HOME = '/blog';

const formatDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

// Home page: the newest blog posts, with a link to the whole blog. Shows nothing until there is a post.
export default function LatestPosts() {
  const { t, language } = useLanguage();
  const [posts, setPosts] = useState([]);

  // Newest posts in the reader's language; any language when there are none in it
  useEffect(() => {
    let alive = true;
    api.getBlogPosts({ limit: COUNT, offset: 0, lang: language })
      .then(res => (res.posts?.length ? res : api.getBlogPosts({ limit: COUNT, offset: 0 })))
      .then(res => { if (alive) setPosts(res.posts || []); })
      .catch(() => { /* the home page works without the blog */ });
    return () => { alive = false; };
  }, [language]);

  if (!posts.length) return null;

  return (
    <section id="blog" className="py-16 lg:py-20 border-b border-stone-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <h2 className="font-serif text-2xl sm:text-3xl text-stone-900">{t('blog.latestTitle')}</h2>
            <p className="text-stone-600">{t('blog.subheading')}</p>
          </div>
          <a href={BLOG_HOME} className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:underline">
            {t('blog.viewAll')} <ArrowRight className="w-4 h-4" />
          </a>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {posts.map(p => (
            <a
              key={p.slug}
              href={`${BLOG_HOME}/${p.slug}`}
              className="group bg-white rounded-md border border-stone-300 overflow-hidden hover:border-emerald-800 transition-colors flex flex-col"
            >
              {p.coverImage && (
                <img src={p.coverImage} alt="" loading="lazy" className="w-full aspect-[16/9] object-cover bg-stone-100" />
              )}
              <div className="p-5 flex-1 flex flex-col gap-2">
                <div className="text-xs text-stone-500">{formatDate(p.publishedAt)}</div>
                <h3 className="font-semibold text-stone-900 leading-snug group-hover:text-emerald-800">{p.title}</h3>
                {p.excerpt && <p className="text-sm text-stone-600 line-clamp-3">{p.excerpt}</p>}
                <span className="mt-auto pt-2 text-sm font-semibold text-emerald-800 inline-flex items-center gap-1">
                  {t('blog.readMore')} <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
