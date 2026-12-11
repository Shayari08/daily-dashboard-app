import React, { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ConfirmDialog, Loading, ThemeButton } from '../components/ui';

function Onboarding() {
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [error, setError] = useState(null);

  // Form data
  const [formData, setFormData] = useState({
    name: '',
    goalsText: '',
    focusAreas: [],
    dailyRoutine: {
      morningRoutine: false,
      eveningRoutine: false,
      exerciseFrequency: 'daily'
    },
    preferences: {
      workStyle: 'balanced',
      mindfulness: false
    },
    specificMetrics: {
      targetExerciseDays: 3,
      targetLearningMinutes: 30,
      targetSleepHours: 8
    }
  });

  // AI-generated preview
  const [aiPreview, setAiPreview] = useState({
    tasks: [],
    habits: [],
    analysis: null
  });

  const totalSteps = 4;

  const focusAreaOptions = [
    ['health', 'Health and fitness'],
    ['career', 'Career and learning'],
    ['productivity', 'Productivity'],
    ['relationships', 'Relationships'],
    ['creativity', 'Creativity'],
    ['finance', 'Finance'],
    ['mindfulness', 'Mindfulness']
  ];

  const handleFocusAreaToggle = (areaId) => {
    setFormData(prev => ({
      ...prev,
      focusAreas: prev.focusAreas.includes(areaId)
        ? prev.focusAreas.filter(id => id !== areaId)
        : [...prev.focusAreas, areaId]
    }));
  };

  const handleNext = async () => {
    const generate = currentStep === 3;
    setCurrentStep(prev => Math.min(prev + 1, totalSteps));
    // Show step 4 first so the wait is visible there
    if (generate) await generateAIPreview();
  };

  const handleBack = () => {
    setCurrentStep(prev => Math.max(prev - 1, 1));
  };

  const handleSkip = async () => {
    setLoading(true);
    setError(null);

    try {
      // Mark onboarding as completed without generating tasks/habits
      await axios.post('/api/onboarding/complete', {
        skipped: true
      }, { withCredentials: true });
    } catch (error) {
      console.warn('Error skipping onboarding via complete:', error);
      try {
        await axios.post('/api/onboarding/skip', {}, { withCredentials: true });
      } catch (fallbackError) {
        console.warn('Error skipping onboarding via skip route:', fallbackError);
      }
    } finally {
      navigate('/dashboard', { replace: true });
    }
  };

  const generateAIPreview = async () => {
    setAiGenerating(true);
    setError(null);

    try {
      const response = await axios.post('/api/onboarding/preview', {
        goalsText: formData.goalsText,
        focusAreas: formData.focusAreas,
        dailyRoutine: formData.dailyRoutine,
        preferences: formData.preferences
      }, { withCredentials: true });

      if (response.data.success) {
        setAiPreview(response.data.preview);
      } else {
        setError('Failed to generate AI suggestions. Please try again.');
        console.error('Preview failed:', response.data);
      }
    } catch (error) {
      console.error('Error generating AI preview:', error);
      setError('AI service unavailable. You can still complete onboarding with basic suggestions.');
    } finally {
      setAiGenerating(false);
    }
  };

  const handleComplete = async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await axios.post('/api/onboarding/complete', {
        name: formData.name,
        goalsText: formData.goalsText,
        focusAreas: formData.focusAreas,
        dailyRoutine: formData.dailyRoutine,
        preferences: formData.preferences,
        specificMetrics: formData.specificMetrics
      }, { withCredentials: true });

      if (response.data.success) {
        // Show success message
        toast.success(`Welcome! Created ${response.data.tasksCreated} tasks and ${response.data.habitsCreated} habits for you.`);
        navigate('/dashboard');
      }
    } catch (error) {
      if (error.response?.data?.alreadyCompleted) {
        // Already done from an earlier submission (e.g. a retried request) —
        // nothing went wrong, just continue on.
        navigate('/dashboard');
        return;
      }
      console.error('Error completing onboarding:', error);
      setError('Failed to save your preferences. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const update = (key, patch) => setFormData(prev => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const renderStep = () => {
    switch (currentStep) {
      case 1:
        return (
          <>
            <h1>Let's get to know you</h1>
            <p className="lead">Write as you would in a notebook. There's no wrong way.</p>
            <label className="field">
              <span>What should we call you?</span>
              <input className="input" placeholder="Your name" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} />
            </label>
            <label className="field">
              <span>What would you like to work on?</span>
              <textarea className="input" placeholder="For example: I want to exercise more, learn Spanish, and feel less overwhelmed at work." value={formData.goalsText} onChange={(e) => setFormData({ ...formData, goalsText: e.target.value })} />
              <span className="hint">{formData.goalsText.trim().length} characters, at least 20</span>
            </label>
          </>
        );

      case 2:
        return (
          <>
            <h1>Where do you want your attention?</h1>
            <p className="lead">Pick as many as you like, at least one.</p>
            <div className="chips" style={{ marginTop: 24 }}>
              {focusAreaOptions.map(([id, label]) => (
                <button type="button" key={id} className="chip" aria-pressed={formData.focusAreas.includes(id)} onClick={() => handleFocusAreaToggle(id)}>{label}</button>
              ))}
            </div>
          </>
        );

      case 3:
        return (
          <>
            <h1>What do your days look like?</h1>
            <p className="lead">All of this is optional.</p>
            <div className="field">
              {[
                ['dailyRoutine', 'morningRoutine', 'I want a morning routine'],
                ['dailyRoutine', 'eveningRoutine', 'I want an evening routine'],
                ['preferences', 'mindfulness', "I'm interested in mindfulness or meditation"]
              ].map(([group, key, label]) => (
                <label className="check" key={key}>
                  <input type="checkbox" checked={formData[group][key]} onChange={(e) => update(group, { [key]: e.target.checked })} />
                  {label}
                </label>
              ))}
            </div>
            <div className="field">
              <span>How do you like to work?</span>
              <div className="seg" role="group" aria-label="Work style">
                {['focused', 'balanced', 'flexible'].map(style => (
                  <button type="button" key={style} aria-pressed={formData.preferences.workStyle === style} onClick={() => update('preferences', { workStyle: style })}>
                    {style.charAt(0).toUpperCase() + style.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            <div className="metrics">
              {[
                ['targetExerciseDays', 'Exercise days a week', 0, 7, 1],
                ['targetLearningMinutes', 'Learning minutes a day', 0, 300, 5],
                ['targetSleepHours', 'Hours of sleep', 4, 12, 0.5]
              ].map(([key, label, min, max, step]) => (
                <label className="field" key={key}>
                  <span>{label}</span>
                  <input className="input" type="number" min={min} max={max} step={step}
                    value={Number.isNaN(formData.specificMetrics[key]) ? '' : formData.specificMetrics[key]}
                    onChange={(e) => update('specificMetrics', { [key]: parseFloat(e.target.value) })} />
                </label>
              ))}
            </div>
          </>
        );

      case 4:
        return (
          <>
            <h1>{aiGenerating ? 'Putting your plan together' : "Here's a gentle start"}</h1>
            <p className="lead">{aiGenerating ? 'Reading your goals. This can take a moment.' : 'You can change any of this later.'}</p>
            {aiGenerating && <Loading label="Working on it" />}
            {!aiGenerating && aiPreview.analysis && (
              <>
                {aiPreview.analysis.insight && <div className="note">{aiPreview.analysis.insight}</div>}
                <h2>Tasks ({aiPreview.tasks.length})</h2>
                <div className="list">
                  {aiPreview.tasks.slice(0, 5).map((task, i) => (
                    <div className="item" key={i}>
                      <div className="grow">{task.title}{task.description && <span className="detail">{task.description}</span>}</div>
                      <span className="small mute">{task.category}</span>
                    </div>
                  ))}
                </div>
                <h2>Habits ({aiPreview.habits.length})</h2>
                <div className="list">
                  {aiPreview.habits.map((habit, i) => (
                    <div className="item" key={i}>
                      <div className="grow">{habit.name}{habit.description && <span className="detail">{habit.description}</span>}</div>
                      <span className="small mute">{habit.frequency}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        );

      default:
        return null;
    }
  };

  const canProceed = () => {
    switch (currentStep) {
      case 1:
        return formData.name.trim().length > 0 && formData.goalsText.trim().length >= 20;
      case 2:
        return formData.focusAreas.length > 0;
      case 3:
        return true; // All fields optional
      case 4:
        return !aiGenerating;
      default:
        return true;
    }
  };

  return (
    <>
      <div className="top"><ThemeButton /></div>
      <main className="ob">
        <div className="steps" role="img" aria-label={`Step ${currentStep} of ${totalSteps}`}>
          {[1, 2, 3, 4].map(i => <i key={i} className={i <= currentStep ? 'f' : ''} />)}
        </div>
        {renderStep()}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="foot">
          <button type="button" className="link" onClick={() => setConfirmSkip(true)} disabled={loading || aiGenerating}>
            {loading ? 'One moment…' : 'Skip for now'}
          </button>
          <div className="row">
            {currentStep > 1 && <button type="button" className="btn" onClick={handleBack} disabled={loading}>Back</button>}
            {currentStep < totalSteps ? (
              <button type="button" className="btn primary" onClick={handleNext} disabled={!canProceed() || aiGenerating}>
                {currentStep === 3 ? 'Make my plan' : 'Next'}
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={handleComplete} disabled={loading || aiGenerating}>
                {loading ? 'Saving…' : 'Start my day'}
              </button>
            )}
          </div>
        </div>
      </main>
      {confirmSkip && (
        <ConfirmDialog
          title="Skip setup?"
          body="You can start with a blank page. To do setup again later, reset your goals from Insights."
          confirmLabel="Skip setup"
          danger={false}
          onConfirm={handleSkip}
          onClose={() => setConfirmSkip(false)}
        />
      )}
    </>
  );
}

export default Onboarding;
