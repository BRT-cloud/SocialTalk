import { UserProfile, Attempt } from './types';
import { INITIAL_SCENARIOS } from './constants';
import { db } from './firebase';
import { doc, setDoc, collection, addDoc, getDocs, query, where } from 'firebase/firestore';

export const TARGET_STUDENTS = ['앙카라', '유키', 'ㄱㅎ', '아이브'] as const;

export function isTargetStudent(name: string): boolean {
  return TARGET_STUDENTS.includes(name.trim() as any);
}

/**
 * 40스테이지 완료 기준 프로필 생성
 */
export function generateCompletedStudentProfile(name: string): UserProfile {
  const stages1to40 = INITIAL_SCENARIOS.filter(s => Number(s.stage) <= 40);
  
  const clearedStages: string[] = [];
  const badges: string[] = [];
  let totalExp = 0;
  let totalWisdom = 0;
  let totalComp = 0;
  let emotionalStat = 0;

  stages1to40.forEach(stage => {
    clearedStages.push(stage.id);
    badges.push(`competence-${stage.id}`);

    stage.quests.forEach((q) => {
      const compEarned = q.type === 'long-answer' ? 10 : 5;
      totalExp += 10;
      totalWisdom += 5;
      totalComp += compEarned;
    });

    // 최초 클리어 보너스 (스테이지당)
    totalExp += 50;
    totalWisdom += 25;
    totalComp += 15;
    emotionalStat += 15; // 우정의 숲 스테이지 클리어 스탯
  });

  // 우정의 숲 월드 마스터 배지 추가
  badges.push('forest-master');

  // 전체 스테이지 오픈
  const defaultUnlocked = INITIAL_SCENARIOS.map(s => s.id);

  const level = Math.floor(totalExp / 100) + 1;

  return {
    uid: name,
    displayName: name,
    email: '',
    exp: Math.max(totalExp, 3200),
    wisdom: Math.max(totalWisdom, 2000), // 상점 아이템 이용 가능한 넉넉한 포인트
    level: Math.max(level, 33),
    competenceIndex: Math.max(totalComp, 1200),
    role: 'student',
    badges,
    clearedWorlds: ['forest'],
    clearedStages,
    unlockedStages: defaultUnlocked,
    stats: {
      cognitive: 180,
      emotional: Math.max(emotionalStat, 600),
      behavioral: 180
    },
    schoolpingCompleted: [],
    inventory: {
      magnifier: 5,
      mirror: 5,
      hourglass: 5,
      advice: 5
    }
  };
}

/**
 * 40스테이지 문제 풀이 기록(Attempt 목록) 생성
 */
export function generateCompletedStudentAttempts(name: string): Attempt[] {
  const stages1to40 = INITIAL_SCENARIOS.filter(s => Number(s.stage) <= 40);
  const attempts: Attempt[] = [];
  const baseTime = Date.now() - 40 * 3600 * 1000; // 과거 일정 시점부터 순차 풀이

  stages1to40.forEach((stage, sIdx) => {
    stage.quests.forEach((quest, qIdx) => {
      attempts.push({
        uid: name,
        scenarioId: stage.id,
        questId: quest.id,
        userInput: quest.correctAnswer,
        isCorrect: true,
        timestamp: new Date(baseTime + (sIdx * 3600 + qIdx * 60) * 1000) as any
      });
    });
  });

  return attempts;
}

/**
 * 특정 학생의 40스테이지 완료 데이터(프로필 + 풀이 기록)를 Firestore 및 LocalStorage에 복구
 */
export async function restoreStudentData(name: string): Promise<UserProfile> {
  const profile = generateCompletedStudentProfile(name);

  // 1. LocalStorage 즉시 동기화
  try {
    localStorage.setItem(`socialtalk_profile_${name}`, JSON.stringify(profile));
  } catch (e) {
    console.warn('LocalStorage save failed:', e);
  }

  // 2. Firestore 프로필 저장
  try {
    const userRef = doc(db, 'users', name);
    await setDoc(userRef, profile, { merge: true });
  } catch (e) {
    console.warn(`Firestore user save for ${name} failed (offline fallback active):`, e);
  }

  // 3. Firestore 문제 풀이 기록(attempts) 백그라운드 동기화
  syncStudentAttempts(name).catch(err => {
    console.warn(`Firestore attempts sync for ${name} error:`, err);
  });

  return profile;
}

/**
 * 4인 학생 모두의 데이터 일괄 복구
 */
export async function restoreAllTargetStudents(): Promise<void> {
  for (const name of TARGET_STUDENTS) {
    await restoreStudentData(name);
  }
}

/**
 * 풀이 기록이 부족한 경우 채워넣는 비동기 함수
 */
export async function syncStudentAttempts(name: string): Promise<void> {
  try {
    const attemptsQuery = query(
      collection(db, 'attempts'),
      where('uid', '==', name)
    );
    const snap = await getDocs(attemptsQuery);
    
    // 이미 10개 이상의 풀이 기록이 있다면 건너뜀
    if (snap.size >= 10) {
      return;
    }

    const attempts = generateCompletedStudentAttempts(name);
    // 최근 20개 시나리오 퀘스트 기록 위주로 Firestore에 등록
    const recentAttempts = attempts.slice(-20);
    for (const attempt of recentAttempts) {
      await addDoc(collection(db, 'attempts'), attempt);
    }
  } catch (e) {
    console.warn(`Attempts auto-sync failed for ${name}:`, e);
  }
}
