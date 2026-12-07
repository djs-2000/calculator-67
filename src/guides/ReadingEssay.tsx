import React from 'react';
import { type GuideItem } from './types';
import { type AcademicSupplement } from './academicSupplements';

interface ReadingEssayProps {
  moduleItem: GuideItem;
  categoryName: string;
  supplement: AcademicSupplement;
  onReturn: () => void;
  onSignOut: () => void;
}

export const ReadingEssay: React.FC<ReadingEssayProps> = ({
  moduleItem,
  categoryName,
  supplement,
  onReturn,
  onSignOut,
}) => {
  return (
    <>
      <nav className="flex items-center justify-between gap-4 text-sm">
        <button
          type="button"
          onClick={onReturn}
          className="underline underline-offset-4 bg-transparent p-0 cursor-pointer"
          style={{ color: '#333333' }}
        >
          ← Return to Module Index
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="text-xs underline underline-offset-4 bg-transparent p-0 cursor-pointer text-[#555555] hover:text-[#333333]"
        >
          Sign Out
        </button>
      </nav>

      <header className="space-y-2 pb-4 border-b border-[#e0e0e0]">
        <div className="text-xs uppercase tracking-widest text-[#666666]">
          Reading Assignment · {categoryName} ·{' '}
          {moduleItem.mode === 'external'
            ? 'External Reference Module'
            : moduleItem.mode === 'embed'
              ? 'Embedded Simulation Module'
              : 'Interactive Diagram Module'}
        </div>
        <h1 className="text-3xl font-normal leading-tight text-[#333333]">
          The Role of Logic in Computational Thinking
        </h1>
        <p className="text-sm italic text-[#555555]">
          Applied Case Study: {moduleItem.title} — {moduleItem.description}
        </p>
        <p className="text-xs text-[#666666] pt-1">
          Curricular Alignment: {supplement.courseAlignment}
        </p>
      </header>

      <section className="space-y-5 text-[16px] leading-[1.8] text-[#333333]">
        <p>
          Computational thinking is the systematic formulation of problems and their
          solutions so that information-processing agents—whether human analysts or
          automated instruments—can execute them reliably. At the foundation of this
          discipline lies formal logic, which establishes explicit rules for representing
          relationships, verifying internal consistency, and deriving valid conclusions
          from stated premises. Whether a student is balancing an algebraic equation,
          constructing a geometric proof, or tracing an iterative procedure, logical
          structure determines whether a chain of reasoning holds under scrutiny. Without
          a disciplined framework for evaluating truth values, conditional branches, and
          invariant properties, complex systems quickly become unpredictable and
          difficult to verify.
        </p>

        <p>
          A central contribution of logic to computational thinking is the joint practice
          of abstraction and decomposition. Rather than confronting an intricate problem
          all at once, an analyst isolates individual state transitions, identifies
          boundary conditions, and expresses constraints in unambiguous notation.
          Deductive inference allows learners to rule out impossible configurations before
          testing candidate states, conserving both instructional time and cognitive
          effort. Similarly, inductive reasoning supports the recognition of recurring
          patterns across successive phases of an investigation. By separating essential
          structural rules from incidental surface details, logical modeling transforms
          open-ended scenarios into manageable sequences of verifiable steps.
        </p>

        <p>
          Equally important is the role of spatial and relational reasoning within
          algorithmic problem solving. Many quantitative models map abstract dependencies
          onto discrete coordinate grids, adjacency tables, or state matrices. Evaluating
          how a single local adjustment propagates through neighboring elements trains
          learners to anticipate cascading effects and preserve system invariants. In
          physics and applied mathematics, trajectory prediction, conservation principles,
          and discrete optimization rely on this exact interplay between symbolic rules
          and geometric intuition. Careful observation of intermediate metrics enables
          practitioners to refine their strategies systematically rather than relying on
          uninformed trial and error.
        </p>

        <p>
          The accompanying diagram and simulation module below illustrate how formal
          constraints govern dynamic state transitions within a bounded environment. As
          you examine the figure, pay close attention to how each local choice alters
          subsequent possibilities, how benchmark records reflect cumulative efficiency,
          and how adherence to invariant rules prevents invalid configurations. Complete
          this reading passage first, then select the subtle simulation link below to
          observe these principles in an interactive setting. Record your observations
          across each phase and compare your accuracy rate against the established
          benchmark.
        </p>
      </section>

      <section className="pt-4 border-t border-[#e0e0e0] space-y-5 text-[15px] leading-[1.75] text-[#333333]">
        <div className="space-y-2">
          <h2 className="text-lg font-normal text-[#333333]">
            Applied Quantitative Objectives &amp; Governing Equations
          </h2>
          <p className="text-sm text-[#4a4a4a] leading-relaxed">
            {supplement.methodology}
          </p>
          <ul className="list-disc pl-6 space-y-1.5 text-sm text-[#333333]">
            {supplement.objectives.map((obj, idx) => (
              <li key={idx}>{obj}</li>
            ))}
          </ul>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm uppercase tracking-widest text-[#666666]">
            Reference Formulas for Observation
          </h3>
          <div className="space-y-2.5 pl-4">
            {supplement.formulas.map((f, idx) => (
              <div key={idx} className="text-sm">
                <div className="font-bold text-[#333333]">
                  {f.label}: <span className="font-normal italic">{f.expression}</span>
                </div>
                <div className="text-xs text-[#555555]">{f.note}</div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
};
