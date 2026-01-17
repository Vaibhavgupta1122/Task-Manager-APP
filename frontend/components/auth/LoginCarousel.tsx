'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence, useMotionValue, useSpring, useTransform } from 'framer-motion';
import { ClipboardList, Target, Zap, TrendingUp, Users, Shield } from 'lucide-react';
import Card3D from '../ui/Card3D';
import GlassPanel from '../ui/GlassPanel';
import Logo from '../ui/Logo';

type Slide = {
  id: number;
  title: string;
  description: string;
  icon: React.ReactNode;
  bgGradient: string;
  textColor: string;
  features: string[];
};

const slides: Slide[] = [
  {
    id: 1,
    title: 'Enterprise Task Management',
    description: 'Streamline your workflow with our powerful kanban board. Track tickets, manage priorities, and collaborate seamlessly across teams.',
    icon: <ClipboardList className="w-16 h-16" />,
    bgGradient: 'from-primary-500/20 via-primary-400/10 to-accent-500/20',
    textColor: 'text-primary-700 dark:text-primary-300',
    features: ['Real-time Collaboration', 'Advanced Filtering', 'SLA Tracking'],
  },
  {
    id: 2,
    title: 'Smart Analytics & Insights',
    description: 'Make data-driven decisions with comprehensive analytics. Monitor team performance, track completion rates, and identify bottlenecks instantly.',
    icon: <TrendingUp className="w-16 h-16" />,
    bgGradient: 'from-accent-500/20 via-accent-400/10 to-primary-500/20',
    textColor: 'text-accent-700 dark:text-accent-300',
    features: ['Performance Metrics', 'Workflow Analytics', 'Trend Analysis'],
  },
  {
    id: 3,
    title: 'Team Collaboration Hub',
    description: 'Connect with your team, assign tasks efficiently, and maintain clear communication channels. Everything you need in one place.',
    icon: <Users className="w-16 h-16" />,
    bgGradient: 'from-purple-500/20 via-purple-400/10 to-primary-500/20',
    textColor: 'text-purple-700 dark:text-purple-300',
    features: ['Team Management', 'Role-Based Access', 'Activity Tracking'],
  },
  {
    id: 4,
    title: 'Secure & Reliable',
    description: 'Enterprise-grade security with hierarchical access control. Your data is protected with industry-leading encryption and compliance standards.',
    icon: <Shield className="w-16 h-16" />,
    bgGradient: 'from-blue-500/20 via-blue-400/10 to-accent-500/20',
    textColor: 'text-blue-700 dark:text-blue-300',
    features: ['Role-Based Security', 'Audit Logs', 'Data Encryption'],
  },
];

const slideVariants = {
  enter: (direction: number) => ({
    x: direction > 0 ? 1000 : -1000,
    opacity: 0,
    rotateY: direction > 0 ? 45 : -45,
    scale: 0.8,
  }),
  center: {
    x: 0,
    opacity: 1,
    rotateY: 0,
    scale: 1,
  },
  exit: (direction: number) => ({
    x: direction < 0 ? 1000 : -1000,
    opacity: 0,
    rotateY: direction < 0 ? 45 : -45,
    scale: 0.8,
  }),
};

const swipeConfidenceThreshold = 10000;
const swipePower = (offset: number, velocity: number) => {
  return Math.abs(offset) * velocity;
};

export default function LoginCarousel() {
  const [[page, direction], setPage] = useState([0, 0]);
  const currentIndex = Math.abs(page % slides.length);

  useEffect(() => {
    const timer = setInterval(() => {
      paginate(1);
    }, 6000);
    return () => clearInterval(timer);
  }, [page]);

  const paginate = (newDirection: number) => {
    setPage([page + newDirection, newDirection]);
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-gradient-to-br from-slate-50 via-primary-50 to-slate-50 dark:from-slate-900 dark:via-primary-900 dark:to-slate-900">
      {/* Animated background mesh */}
      <div className="absolute inset-0 bg-gradient-mesh opacity-30 dark:opacity-30 opacity-10" />
      
      {/* Floating orbs */}
      <motion.div
        className="absolute top-20 right-20 h-96 w-96 rounded-full bg-primary-500/10 dark:bg-primary-500/20 blur-3xl"
        animate={{
          x: [0, 100, 0],
          y: [0, 50, 0],
          scale: [1, 1.2, 1],
        }}
        transition={{
          duration: 20,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      />
      <motion.div
        className="absolute bottom-20 left-20 h-80 w-80 rounded-full bg-accent-500/10 dark:bg-accent-500/20 blur-3xl"
        animate={{
          x: [0, -100, 0],
          y: [0, -50, 0],
          scale: [1, 1.3, 1],
        }}
        transition={{
          duration: 18,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      />

      {/* Logo */}
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        className="absolute top-8 left-8 z-20"
      >
        <GlassPanel intensity="medium" className="flex items-center gap-3 px-4 py-2">
          <Logo size={32} animated={true} />
          <span className="text-xl font-bold text-slate-900 dark:text-white">Valtrix</span>
        </GlassPanel>
      </motion.div>
      
      <div className="h-full flex flex-col justify-center items-center relative z-10 px-8">
        <div className="relative w-full max-w-2xl mx-auto">
          <AnimatePresence initial={false} custom={direction} mode="wait">
            <motion.div
              key={page}
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{
                x: { type: 'spring', stiffness: 300, damping: 30 },
                opacity: { duration: 0.3 },
                rotateY: { type: 'spring', stiffness: 300, damping: 30 },
                scale: { type: 'spring', stiffness: 300, damping: 30 },
              }}
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={1}
              onDragEnd={(e, { offset, velocity }) => {
                const swipe = swipePower(offset.x, velocity.x);
                if (swipe < -swipeConfidenceThreshold) {
                  paginate(1);
                } else if (swipe > swipeConfidenceThreshold) {
                  paginate(-1);
                }
              }}
              style={{ transformStyle: 'preserve-3d' }}
              className="w-full"
            >
              <Card3D intensity={10}>
                <GlassPanel intensity="strong" className="p-12 text-center">
                  <motion.div
                    initial={{ scale: 0.8, opacity: 0, rotateY: -20 }}
                    animate={{ scale: 1, opacity: 1, rotateY: 0 }}
                    transition={{ delay: 0.2, type: 'spring', stiffness: 300 }}
                    className="w-32 h-32 mx-auto mb-8 rounded-3xl flex items-center justify-center bg-gradient-to-br from-primary-500/10 to-accent-500/10 dark:from-primary-500/20 dark:to-accent-500/20 backdrop-blur-xl border border-slate-300/30 dark:border-white/10 shadow-3d"
                    style={{ transformStyle: 'preserve-3d' }}
                  >
                    <motion.div
                      animate={{ rotate: [0, 5, -5, 0] }}
                      transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
                      className={`${slides[currentIndex].textColor}`}
                    >
                      {slides[currentIndex].icon}
                    </motion.div>
                  </motion.div>
                  
                  <motion.h2 
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.3 }}
                    className={`text-4xl md:text-5xl font-bold mb-6 ${slides[currentIndex].textColor}`}
                  >
                    {slides[currentIndex].title}
                  </motion.h2>
                  
                  <motion.p 
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.4 }}
                    className="text-lg text-slate-600 dark:text-gray-300 mb-8 leading-relaxed max-w-xl mx-auto"
                  >
                    {slides[currentIndex].description}
                  </motion.p>

                  <motion.div
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 0.5 }}
                    className="flex flex-wrap justify-center gap-3"
                  >
                    {slides[currentIndex].features.map((feature, idx) => (
                      <motion.span
                        key={idx}
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ delay: 0.6 + idx * 0.1, type: 'spring', stiffness: 300 }}
                        className="px-4 py-2 rounded-full bg-slate-900/10 dark:bg-white/10 backdrop-blur-sm border border-slate-900/20 dark:border-white/20 text-sm font-medium text-slate-900 dark:text-white"
                      >
                        {feature}
                      </motion.span>
                    ))}
                  </motion.div>
                </GlassPanel>
              </Card3D>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Pagination dots */}
        <div className="flex space-x-3 mt-12">
          {slides.map((_, index) => (
            <motion.button
              key={index}
              onClick={() => {
                const direction = index > currentIndex ? 1 : -1;
                setPage([index, direction]);
              }}
              className={`relative w-3 h-3 rounded-full transition-all duration-300 ${
                currentIndex === index 
                  ? 'bg-slate-900 dark:bg-white scale-125 shadow-glow-primary' 
                  : 'bg-slate-900/30 dark:bg-white/30 hover:bg-slate-900/50 dark:hover:bg-white/50 scale-100'
              }`}
              whileHover={{ scale: 1.2 }}
              whileTap={{ scale: 0.9 }}
              aria-label={`Go to slide ${index + 1}`}
            >
              {currentIndex === index && (
                <motion.span
                  layoutId="pagination"
                  className="absolute inset-0 rounded-full bg-slate-900 dark:bg-white"
                  initial={false}
                  transition={{
                    type: 'spring',
                    stiffness: 400,
                    damping: 30,
                  }}
                />
              )}
            </motion.button>
          ))}
        </div>
      </div>
      
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="absolute bottom-8 left-0 right-0 text-center text-sm text-slate-600/70 dark:text-white/60 z-10"
      >
        © {new Date().getFullYear()} TechBerry InfoTech Pvt. Ltd. All rights reserved.
      </motion.div>
    </div>
  );
}
